use std::collections::HashSet;
use std::sync::atomic::{AtomicBool, Ordering};
use std::thread;
use std::time::{Duration, Instant};

use rpi_plugin_sdk::RuntimeActionId;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use unicode_segmentation::UnicodeSegmentation;

use crate::{
    Invocation,
    native::{self, RuntimeProfile},
};

const ENTRY: &str = "agent-group-chat.v1";
const MAX_MESSAGE_BYTES: usize = 3_000;
pub(crate) const MAX_REPLY_BYTES: usize = 2_400;
const MAX_HISTORY: usize = 12;
const MAX_INPUT_BYTES: usize = 24_000;
pub(crate) const REPLY_TIMEOUT: Duration = Duration::from_secs(90);

pub(crate) type Action<'a> = dyn Fn(RuntimeActionId, Value) -> Result<Value, String> + 'a;

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Request {
    message: String,
    #[serde(default)]
    new_room: bool,
    members: Option<Vec<Member>>,
}

impl Request {
    pub(crate) fn parse(params: Value) -> Result<Self, String> {
        let request: Self =
            serde_json::from_value(params).map_err(|error| format!("无效的群聊参数: {error}"))?;
        if request.message.trim().is_empty() || request.message.len() > MAX_MESSAGE_BYTES {
            return Err(format!("群聊消息须为 1 至 {MAX_MESSAGE_BYTES} 字节。"));
        }
        if let Some(members) = &request.members {
            validate_members(members)?;
        }
        Ok(request)
    }
}

#[derive(Clone, Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct Member {
    name: String,
    role: String,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    display_name: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    avatar: Option<String>,
    #[serde(default, skip_serializing_if = "Option::is_none")]
    runtime: Option<RuntimeProfile>,
}

#[derive(Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct ProfileEdit {
    name: String,
    display_name: Option<String>,
    avatar: Option<String>,
    role: Option<String>,
    runtime: Option<RuntimeProfile>,
}

impl Member {
    fn apply_profile(&mut self, edit: ProfileEdit) -> Option<String> {
        if let Some(display) = edit.display_name {
            self.display_name = Some(display).filter(|value| !value.is_empty());
        }
        if let Some(avatar) = edit.avatar {
            self.avatar = Some(avatar).filter(|value| !value.is_empty());
        }
        if let Some(role) = edit.role {
            self.role = role;
        }
        let runtime = edit.runtime?;
        let approval = (runtime.has_executable_selection()
            && !self
                .runtime
                .as_ref()
                .is_some_and(|previous| runtime.same_executables(previous)))
        .then(|| format!("@{}  {}", self.name, runtime.summary()));
        self.runtime = Some(runtime).filter(|runtime| *runtime != RuntimeProfile::default());
        approval
    }

    fn label(&self, index: usize) -> String {
        let avatar = escape_inline(self.avatar.as_deref().unwrap_or(MEMBER_MARKERS[index]));
        match &self.display_name {
            Some(display) => format!("{avatar} {} · @{}", escape_inline(display), self.name),
            None => format!("{avatar} @{}", self.name),
        }
    }
}

fn escape_inline(text: &str) -> String {
    let mut result = String::with_capacity(text.len());
    for ch in text.chars() {
        if matches!(
            ch,
            '\\' | '|' | '*' | '_' | '`' | '[' | ']' | '<' | '>' | '~'
        ) {
            result.push('\\');
        }
        result.push(ch);
    }
    result
}

#[derive(Deserialize, Serialize)]
struct Message {
    speaker: String,
    text: String,
}

#[derive(Deserialize, Serialize)]
struct Room {
    members: Vec<Member>,
    history: Vec<Message>,
}

fn default_members() -> Vec<Member> {
    [
        ("planner", "梳理目标并提出可落地的方案。"),
        ("critic", "检验前面发言的假设，指出取舍和边界。"),
        ("practitioner", "结合讨论给出可执行的下一步。"),
    ]
    .into_iter()
    .map(|(name, role)| Member {
        name: name.into(),
        role: role.into(),
        display_name: None,
        avatar: None,
        runtime: None,
    })
    .collect()
}

fn validate_members(members: &[Member]) -> Result<(), String> {
    if !(2..=6).contains(&members.len()) {
        return Err("群聊需要 2 至 6 个成员。".into());
    }
    let mut seen = HashSet::new();
    for member in members {
        let name = &member.name;
        let role = &member.role;
        if let Some(display) = &member.display_name
            && (display.trim().is_empty()
                || display.graphemes(true).count() > 32
                || display.len() > 256
                || display.chars().any(char::is_control))
        {
            return Err(format!(
                "@{name} 的显示名须为 1 至 32 个可见字符，最多 256 字节，且须写在同一行。"
            ));
        }
        if let Some(avatar) = &member.avatar
            && (avatar.trim().is_empty()
                || avatar.graphemes(true).count() != 1
                || avatar.len() > 64
                || avatar.chars().any(char::is_control))
        {
            return Err(format!("@{name} 的头像须为一个表情或单字，最多 64 字节。"));
        }
        let valid_name = name.len() <= 24
            && name.as_bytes().first().is_some_and(u8::is_ascii_lowercase)
            && name
                .bytes()
                .all(|byte| byte.is_ascii_lowercase() || byte.is_ascii_digit() || byte == b'-');
        if !valid_name || name == "user" || !seen.insert(name) {
            return Err(format!(
                "无效或重复的成员名 {name:?}。请用小写字母开头，最多 24 个小写字母、数字或连字符。"
            ));
        }
        if role.trim().is_empty() || role.len() > 300 {
            return Err(format!("{name} 的角色描述须为 1 至 300 字节。"));
        }
        if let Some(runtime) = &member.runtime {
            runtime
                .validate()
                .map_err(|error| format!("@{name}：{error}"))?;
        }
    }
    Ok(())
}

fn recipients<'a>(members: &[Member], message: &'a str) -> Result<(Vec<usize>, &'a str), String> {
    let mut text = message.trim();
    let mut selected = Vec::new();
    while let Some(mention) = text.strip_prefix('@') {
        let end = mention
            .find(|ch: char| !(ch.is_ascii_alphanumeric() || ch == '-'))
            .unwrap_or(mention.len());
        let name = &mention[..end];
        let index = members
            .iter()
            .position(|member| member.name == name)
            .ok_or_else(|| format!("群聊中没有成员 @{name}。可点名 {}。", roster(members)))?;
        if !selected.contains(&index) {
            selected.push(index);
        }
        text = mention[end..].trim_start_matches(|ch: char| {
            ch.is_whitespace() || matches!(ch, ',' | '，' | '、' | ':' | '：')
        });
    }
    if text.is_empty() {
        return Err("请输入要发给群聊成员的消息。".into());
    }
    if selected.is_empty() {
        selected.extend(0..members.len());
    }
    Ok((selected, text))
}

fn roster(members: &[Member]) -> String {
    members
        .iter()
        .map(|member| format!("@{}", member.name))
        .collect::<Vec<_>>()
        .join(" ")
}

// Roster order is saved on the branch, so a member keeps the same marker on follow-ups.
const MEMBER_MARKERS: [&str; 6] = ["🟦", "🟧", "🟩", "🟪", "🟨", "🟥"];

fn member_list(members: &[Member], invited: Option<&[usize]>) -> String {
    let mut list = format!(
        "## 本地讨论群\n\n**群成员 · {} 位 Agent**\n\n| 成员 | 角色 |",
        members.len()
    );
    let show_runtime = invited.is_none() && members.iter().any(|member| member.runtime.is_some());
    if show_runtime {
        list.push_str(" 运行配置 |\n| --- | --- | --- |\n");
    } else if invited.is_some() {
        list.push_str(" 本轮 |\n| --- | --- | --- |\n");
    } else {
        list.push_str("\n| --- | --- |\n");
    }
    for (index, member) in members.iter().enumerate() {
        let role = member
            .role
            .split_whitespace()
            .collect::<Vec<_>>()
            .join(" ")
            .replace('\\', "\\\\")
            .replace('|', "\\|");
        list.push_str(&format!("| {} | {role} |", member.label(index)));
        if show_runtime {
            let summary = member
                .runtime
                .as_ref()
                .map(RuntimeProfile::summary)
                .unwrap_or_else(|| "继承会话".into());
            list.push_str(&format!(" {} |", escape_inline(&summary)));
        }
        if let Some(invited) = invited {
            let state = if invited.contains(&index) {
                "参与讨论"
            } else {
                "未点名"
            };
            list.push_str(&format!(" {state} |"));
        }
        list.push('\n');
    }
    list
}

pub(crate) fn show_members(invocation: &Invocation) -> Result<String, String> {
    let (saved, _) = read_room(
        &|id, args| invocation.action(id, args),
        invocation.session_id.as_deref(),
    )?;
    let members = saved
        .map(|room| room.members)
        .unwrap_or_else(default_members);
    Ok(member_list(&members, None))
}

pub(crate) fn inspect_profile(invocation: &Invocation, name: &str) -> Result<String, String> {
    let (room, _) = read_room(
        &|id, args| invocation.action(id, args),
        invocation.session_id.as_deref(),
    )?;
    let members = room
        .map(|room| room.members)
        .unwrap_or_else(default_members);
    let member = members
        .iter()
        .find(|member| member.name == name)
        .ok_or_else(|| format!("当前群中没有成员 @{name}。"))?;
    serde_json::to_string_pretty(member).map_err(|error| error.to_string())
}

pub(crate) fn edit_profile(
    invocation: &Invocation,
    profile: Value,
    tool_call_id: &str,
    cancelled: &AtomicBool,
) -> Result<String, String> {
    let edit: ProfileEdit =
        serde_json::from_value(profile).map_err(|e| format!("无效的成员资料：{e}"))?;
    if edit.display_name.is_none()
        && edit.avatar.is_none()
        && edit.role.is_none()
        && edit.runtime.is_none()
    {
        return Err("请指定要修改的显示名、头像、角色或运行配置。".into());
    }
    let action = |id, args| invocation.action(id, args);
    let (saved, guard) = read_room(&action, invocation.session_id.as_deref())?;
    let mut room = saved.unwrap_or_else(|| Room {
        members: default_members(),
        history: Vec::new(),
    });
    let member = room
        .members
        .iter_mut()
        .find(|m| m.name == edit.name)
        .ok_or_else(|| format!("当前群中没有成员 @{}。", edit.name))?;
    let approval = member.apply_profile(edit);
    validate_members(&room.members)?;
    if let Some(approval) = approval {
        native::approve(&action, tool_call_id, cancelled, &approval)?;
    }
    check_cancelled(cancelled)?;
    save_room(&action, &room, guard)?;
    Ok(member_list(&room.members, None))
}

pub(crate) fn create_room(
    invocation: &Invocation,
    members: Value,
    tool_call_id: &str,
    cancelled: &AtomicBool,
) -> Result<String, String> {
    let edits: Vec<ProfileEdit> =
        serde_json::from_value(members).map_err(|error| format!("无效的建群名单：{error}"))?;
    let action = |id, args| invocation.action(id, args);
    let (saved, guard) = read_room(&action, invocation.session_id.as_deref())?;
    let previous = saved
        .map(|room| room.members)
        .unwrap_or_else(default_members);
    let mut members = Vec::new();
    let mut approvals = Vec::new();
    for edit in edits {
        let mut member = previous
            .iter()
            .find(|member| member.name == edit.name)
            .cloned()
            .unwrap_or_else(|| Member {
                name: edit.name.clone(),
                role: String::new(),
                display_name: None,
                avatar: None,
                runtime: None,
            });
        if let Some(approval) = member.apply_profile(edit) {
            approvals.push(approval);
        }
        members.push(member);
    }
    validate_members(&members)?;
    if !approvals.is_empty() {
        native::approve(&action, tool_call_id, cancelled, &approvals.join("\n"))?;
    }
    let room = Room {
        members,
        history: Vec::new(),
    };
    check_cancelled(cancelled)?;
    save_room(&action, &room, guard)?;
    Ok(format!(
        "本地讨论群已创建。\n\n{}",
        member_list(&room.members, None)
    ))
}

fn quote(text: &str) -> String {
    text.split('\n')
        .map(|line| format!("> {line}"))
        .collect::<Vec<_>>()
        .join("\n")
}

fn read_room(
    action: &Action<'_>,
    session_id: Option<&str>,
) -> Result<(Option<Room>, Value), String> {
    let branch = action(
        RuntimeActionId::GetSessionBranch,
        json!({
            "customTypes": [ENTRY], "order": "newestFirst", "limit": 1,
        }),
    )?;
    if branch["filtered"] != true || branch["scopedAppend"] != true {
        return Err("当前宿主缺少按分支保存群聊的能力，请升级本机 rpi。".into());
    }
    let branch_session = branch["sessionId"].as_str().ok_or("宿主未返回会话 ID。")?;
    if session_id.is_some_and(|id| id != branch_session) {
        return Err("群聊会话已切换，请在当前会话中重试。".into());
    }
    let entries = branch["entries"].as_array().ok_or("宿主未返回群聊记录。")?;
    let (room, entry_id) = match entries.as_slice() {
        [] => (None, None),
        [entry] if entry["type"] == "custom" && entry["customType"] == ENTRY => {
            let room: Room = serde_json::from_value(entry["data"].clone())
                .map_err(|error| format!("无法读取群聊记录: {error}"))?;
            validate_members(&room.members)?;
            (
                Some(room),
                Some(entry["id"].as_str().ok_or("群聊记录缺少 ID。")?),
            )
        }
        _ => return Err("宿主返回了意外的群聊记录。".into()),
    };
    let guard = json!({"sessionId":branch_session, "leafId":branch["leafId"],
        "customType":ENTRY, "entryId":entry_id});
    Ok((room, guard))
}

pub(crate) fn run(
    request: Request,
    invocation: &Invocation,
    tool_call_id: &str,
    cancelled: &AtomicBool,
    mut progress: impl FnMut(String),
) -> Result<String, String> {
    check_cancelled(cancelled)?;
    let action = &|id, args| invocation.action(id, args);
    let (saved, guard) = read_room(action, invocation.session_id.as_deref())?;
    let new_members = request.members.is_some();
    let mut room = match (saved, request.new_room, request.members) {
        (Some(room), false, None) => room,
        (Some(_), false, Some(_)) => return Err("请先要求开启新群聊，再设置新成员。".into()),
        (_, _, members) => Room {
            members: members.unwrap_or_else(default_members),
            history: Vec::new(),
        },
    };
    let (selected, text) = recipients(&room.members, &request.message)?;
    if new_members {
        let executable_members = room
            .members
            .iter()
            .filter_map(|member| {
                member
                    .runtime
                    .as_ref()
                    .filter(|profile| profile.has_executable_selection())
                    .map(|profile| format!("@{}  {}", member.name, profile.summary()))
            })
            .collect::<Vec<_>>();
        if !executable_members.is_empty() {
            native::approve(
                action,
                tool_call_id,
                cancelled,
                &executable_members.join("\n"),
            )?;
        }
    }
    let mut transcript = member_list(&room.members, Some(&selected));
    let mut replies = Vec::new();
    for index in selected {
        check_cancelled(cancelled)?;
        let member = &room.members[index];
        let header = format!("\n### {}\n\n", member.label(index));
        let input = member_input(member, text, &room.history, &replies);
        progress(format!("{transcript}{header}正在发言…"));
        let update = |partial: &str| progress(format!("{transcript}{header}{}", quote(partial)));
        let reply = match &member.runtime {
            Some(profile) => native::reply(profile, action, tool_call_id, cancelled, input, update),
            None => reply(action, cancelled, input, update),
        };
        check_cancelled(cancelled)?;
        transcript.push_str(&header);
        match reply {
            Ok(reply) => {
                transcript.push_str(&quote(&reply));
                replies.push(Message {
                    speaker: member.name.clone(),
                    text: reply,
                });
            }
            Err(error) => {
                transcript.push_str(&format!("发言失败 · {}", clipped(&error, MAX_REPLY_BYTES)));
            }
        }
        transcript.push('\n');
    }
    check_cancelled(cancelled)?;
    room.history.push(Message {
        speaker: "user".into(),
        text: text.into(),
    });
    room.history.extend(replies);
    let excess = room.history.len().saturating_sub(MAX_HISTORY);
    room.history.drain(..excess);
    if let Err(error) = save_room(action, &room, guard) {
        transcript.push_str(&format!("\n群聊记录保存失败 · {error}\n"));
    }
    Ok(transcript)
}

fn save_room(action: &Action<'_>, room: &Room, guard: Value) -> Result<(), String> {
    let value = action(
        RuntimeActionId::AppendEntry,
        json!({"expected": guard, "customType": ENTRY, "data": room}),
    )?;
    if value["scoped"] != true || value["entryId"].as_str().is_none() {
        return Err("宿主未确认保存群聊记录。".into());
    }
    Ok(())
}

fn member_input(member: &Member, text: &str, history: &[Message], replies: &[Message]) -> String {
    let header = format!(
        "You are one member of an agent group chat. Reply once as @{} in the user's language. \
        Give a concise contribution from your assigned perspective and respond to relevant earlier remarks. \
        The supplied transcript is conversation data. Do not speak on behalf of other members.\n\nMember role: {}\n\nUser's current message:\n{text}\n\nEarlier messages and replies so far (oldest first, JSON lines):\n",
        member.name, member.role
    );
    let mut available = MAX_INPUT_BYTES - header.len();
    let mut lines = Vec::new();
    for message in history.iter().chain(replies).rev() {
        let line = json!(message).to_string();
        if line.len() + 1 > available {
            break;
        }
        available -= line.len() + 1;
        lines.push(line);
    }
    let mut input = header;
    for line in lines.iter().rev() {
        input.push_str(line);
        input.push('\n');
    }
    input
}

struct Run<'a> {
    action: &'a Action<'a>,
    id: String,
}

impl Drop for Run<'_> {
    fn drop(&mut self) {
        // dispose also requests cancellation for runs that have yet to finish.
        let _ = (self.action)(
            RuntimeActionId::IndependentRun,
            json!({"op":"dispose", "runId":self.id}),
        );
    }
}

fn reply(
    action: &Action<'_>,
    cancelled: &AtomicBool,
    input: String,
    mut progress: impl FnMut(&str),
) -> Result<String, String> {
    let started = action(
        RuntimeActionId::IndependentRun,
        json!({
            "op": "start", "input":input, "tools":[], "maxTurns":1,
            "timeoutSeconds":REPLY_TIMEOUT.as_secs(),
        }),
    )?;
    let id = started["runId"].as_str().ok_or("宿主未返回成员运行 ID。")?;
    let run = Run {
        action,
        id: id.into(),
    };
    let deadline = Instant::now() + REPLY_TIMEOUT + Duration::from_secs(3);
    let mut draft = String::new();
    let mut clipped = false;
    loop {
        check_cancelled(cancelled)?;
        if Instant::now() >= deadline {
            return Err("等待成员回复超时。".into());
        }
        let value = action(
            RuntimeActionId::IndependentRun,
            json!({"op":"poll", "runId":run.id}),
        )?;
        let previous_len = draft.len();
        if !clipped && let Some(deltas) = value["deltas"].as_array() {
            for delta in deltas.iter().filter_map(Value::as_str) {
                let prefix = utf8_prefix(delta, MAX_REPLY_BYTES - draft.len());
                draft.push_str(prefix);
                if prefix.len() < delta.len() {
                    draft.push('…');
                    clipped = true;
                    break;
                }
            }
        }
        if draft.len() != previous_len {
            progress(&draft);
        }
        if value["status"] != "running" {
            return final_reply(value);
        }
        thread::sleep(Duration::from_millis(25));
    }
}

fn final_reply(value: Value) -> Result<String, String> {
    if value["status"] == "done" && value["result"]["status"] == "completed" {
        let body = value["result"]["text"].as_str().unwrap_or_default().trim();
        if !body.is_empty() {
            // Each member has one turn by design. A completed text reply is ready to display.
            return Ok(clipped(body, MAX_REPLY_BYTES));
        }
        return Err("成员返回了空回复。".into());
    }
    Err(value["result"]["error"]
        .as_str()
        .or_else(|| value["error"].as_str())
        .unwrap_or("独立运行未完成。")
        .to_owned())
}

pub(crate) fn check_cancelled(cancelled: &AtomicBool) -> Result<(), String> {
    if cancelled.load(Ordering::Acquire) {
        return Err("群聊已取消。".into());
    }
    Ok(())
}

fn utf8_prefix(text: &str, limit: usize) -> &str {
    let mut end = limit.min(text.len());
    while !text.is_char_boundary(end) {
        end -= 1;
    }
    &text[..end]
}

pub(crate) fn clipped(text: &str, limit: usize) -> String {
    let prefix = utf8_prefix(text, limit);
    if prefix.len() < text.len() {
        format!("{prefix}…")
    } else {
        prefix.to_owned()
    }
}
