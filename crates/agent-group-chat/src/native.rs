//! Individually configured members use the same exact native RPC startup as Work.
use std::path::{Path, PathBuf};
use std::process::Stdio;
use std::sync::atomic::AtomicBool;
use std::time::Duration;

use rpi_extcore::host::{HostSession, SessionOptions};
use rpi_extcore::process::background_command;
use rpi_extcore::resources::{
    MainPackage, ResourceScope, ResourceSelection, ResourceStartup, ResourceTools,
};
use rpi_extcore::run::RunOutcome;
use rpi_plugin_sdk::RuntimeActionId;
use serde::{Deserialize, Serialize};
use serde_json::{Value, json};
use uuid::Uuid;

use crate::chat::{Action, REPLY_TIMEOUT, check_cancelled, clipped};

#[derive(Clone, Debug, Default, PartialEq, Serialize, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct RuntimeProfile {
    pub(crate) provider: Option<String>,
    pub(crate) model: Option<String>,
    pub(crate) thinking: Option<String>,
    pub(crate) prompt: Option<String>,
    pub(crate) package: Option<MainPackage>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) extensions: Vec<ResourceRef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) skills: Vec<ResourceRef>,
    #[serde(default, skip_serializing_if = "Vec::is_empty")]
    pub(crate) tools: Vec<String>,
}

#[derive(Clone, Debug, PartialEq, Serialize, Deserialize)]
#[serde(deny_unknown_fields)]
pub(crate) struct ResourceRef {
    name: String,
    scope: ResourceScope,
}

impl RuntimeProfile {
    pub(crate) fn validate(&self) -> Result<(), String> {
        for value in [&self.provider, &self.model].into_iter().flatten() {
            if value.trim() != value
                || value.is_empty()
                || value.starts_with('-')
                || value.len() > 192
                || value.chars().any(char::is_control)
            {
                return Err("模型和提供商需要填写宿主目录里的有效 ID。".into());
            }
        }
        if self.provider.is_some() && self.model.is_none() {
            return Err("指定提供商时也要填写模型 ID。".into());
        }
        if let Some(thinking) = self.thinking.as_deref()
            && !["off", "minimal", "low", "medium", "high", "xhigh", "max"].contains(&thinking)
        {
            return Err("无效的推理级别。".into());
        }
        if let Some(prompt) = &self.prompt
            && (prompt.trim().is_empty() || prompt.len() > 12_000)
        {
            return Err("成员提示词须为 1 至 12,000 字节。".into());
        }
        if self.extensions.len() > 8 || self.skills.len() > 8 || self.tools.len() > 24 {
            return Err("每位成员最多选择 8 个扩展、8 个技能和 24 个工具。".into());
        }
        for resource in self.extensions.iter().chain(&self.skills) {
            validate_name(&resource.name)?;
        }
        if let Some(package) = &self.package {
            validate_name(&package.name)?;
            if package.instructions.len() > 8
                || package
                    .instructions
                    .iter()
                    .any(|p| p.is_empty() || p.len() > 255)
            {
                return Err("最多选择 8 个 Package 指令文件，每个路径最多 255 字节。".into());
            }
        }
        for tool in &self.tools {
            validate_name(tool)?;
            if tool == "agent_group_chat" {
                return Err("成员不能递归调用本地群聊。".into());
            }
        }
        Ok(())
    }

    pub(crate) fn has_executable_selection(&self) -> bool {
        self.package.is_some() || !self.extensions.is_empty() || !self.tools.is_empty()
    }

    pub(crate) fn same_executables(&self, previous: &Self) -> bool {
        self.package.as_ref().map(|p| (&p.name, p.scope))
            == previous.package.as_ref().map(|p| (&p.name, p.scope))
            && self.extensions == previous.extensions
            && self.tools == previous.tools
    }

    pub(crate) fn summary(&self) -> String {
        let mut parts = Vec::new();
        if let Some(model) = &self.model {
            parts.push(match &self.provider {
                Some(provider) => format!("{provider}/{model}"),
                None => model.clone(),
            });
        } else {
            parts.push("跟随会话模型".into());
        }
        if let Some(thinking) = &self.thinking {
            parts.push(format!("推理 {thinking}"));
        }
        if self.prompt.is_some() {
            parts.push("自定义提示词".into());
        }
        if let Some(package) = &self.package {
            parts.push(format!(
                "Package {}:{}",
                scope_name(package.scope.unwrap_or(ResourceScope::Project)),
                package.name
            ));
        }
        if !self.extensions.is_empty() {
            parts.push(format!("扩展 {}", describe_refs(&self.extensions)));
        }
        if !self.skills.is_empty() {
            parts.push(format!("技能 {}", describe_refs(&self.skills)));
        }
        if !self.tools.is_empty() {
            parts.push(format!("工具 {}", self.tools.join("、")));
        }
        parts.join(" · ")
    }
}

fn validate_name(name: &str) -> Result<(), String> {
    if name.len() <= 128
        && name
            .as_bytes()
            .first()
            .is_some_and(u8::is_ascii_alphanumeric)
        && name
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-' | b'.'))
    {
        return Ok(());
    }
    Err(format!(
        "无效的资源或工具 ID {name:?}。请使用宿主已安装资源的名称。"
    ))
}

fn scope_name(scope: ResourceScope) -> &'static str {
    match scope {
        ResourceScope::Project => "project",
        ResourceScope::Global => "global",
    }
}

fn describe_refs(resources: &[ResourceRef]) -> String {
    resources
        .iter()
        .map(|resource| format!("{}:{}", scope_name(resource.scope), resource.name))
        .collect::<Vec<_>>()
        .join("、")
}

pub(crate) fn reply(
    profile: &RuntimeProfile,
    action: &Action<'_>,
    tool_call_id: &str,
    cancelled: &AtomicBool,
    input: String,
    progress: impl FnMut(&str),
) -> Result<String, String> {
    check_cancelled(cancelled)?;
    let context = action(RuntimeActionId::GetExecutionContext, json!({}))?;
    let project = context["cwd"]
        .as_str()
        .map(PathBuf::from)
        .filter(|p| p.is_absolute())
        .ok_or("宿主未提供项目路径。")?;
    let executable =
        std::env::current_exe().map_err(|error| format!("无法定位当前 rpi：{error}"))?;
    let temporary = std::env::temp_dir()
        .canonicalize()
        .and_then(tempfile::tempdir_in)
        .map_err(|error| format!("无法创建成员临时会话：{error}"))?;
    let runtime = tokio::runtime::Builder::new_current_thread()
        .enable_all()
        .build()
        .map_err(|error| error.to_string())?;
    let deadline = tokio::time::Instant::now() + REPLY_TIMEOUT;
    runtime.block_on(async {
        let (child, explicit_extensions) = bounded(cancelled, deadline, async {
            let selection = selection(profile, &executable, &project, temporary.path()).await?;
            let explicit_extensions = selection.extensions.clone();
            let provider = profile.provider.clone().or_else(|| {
                if profile.model.is_some() {
                    None
                } else {
                    context["model"]["provider"].as_str().map(str::to_owned)
                }
            });
            let model = profile
                .model
                .clone()
                .or_else(|| context["model"]["id"].as_str().map(str::to_owned));
            let child = HostSession::spawn_options(SessionOptions {
                executable,
                project,
                session_id: Uuid::new_v4().to_string(),
                session_dir: Some(temporary.path().join("sessions")),
                saved_session: None,
                fork_source: None,
                timings_dir: temporary.path().join("timings"),
                model,
                provider,
                permission_gate: false,
                bypass: false,
                resources: Some(ResourceStartup::Exact(selection)),
            })
            .await?;
            Ok((child, explicit_extensions))
        })
        .await?;
        let result = bounded(cancelled, deadline, async {
            let state = child.state_unlocked().await?;
            let expected_id = profile
                .model
                .as_deref()
                .or_else(|| context["model"]["id"].as_str());
            let expected_provider = if profile.model.is_none() {
                context["model"]["provider"].as_str()
            } else {
                profile.provider.as_deref()
            };
            if expected_id.is_some_and(|id| state["modelId"] != id)
                || expected_provider.is_some_and(|provider| state["provider"] != provider)
            {
                return Err("rpi 没有选中指定模型。请核对提供商、完整模型 ID 和本机认证。".into());
            }
            let observed = child
                .command(
                    "get_resource_state",
                    json!({"version":1}),
                    Duration::from_secs(8),
                )
                .await?;
            verify_resources(&observed, &profile.tools, &explicit_extensions)?;
            if let Some(level) = &profile.thinking {
                child.set_thinking_level(level).await?;
            }
            run_prompt(&child, action, tool_call_id, input, progress).await
        })
        .await;
        child.terminate().await;
        result
    })
}

fn verify_resources(
    observed: &Value,
    tools: &[String],
    extensions: &[String],
) -> Result<(), String> {
    let effective = observed["modelEffectiveTools"]
        .as_array()
        .ok_or("宿主未报告成员实际可用的工具。")?;
    if effective.len() != tools.len()
        || tools
            .iter()
            .any(|tool| !effective.iter().any(|entry| entry == tool))
    {
        return Err("成员实际可用的工具与配置不符。".into());
    }
    let loaded = observed["loadedExtensions"]
        .as_array()
        .ok_or("宿主未报告实际加载的成员扩展。")?;
    for extension in extensions {
        let canonical = Path::new(extension)
            .canonicalize()
            .map_err(|_| "所选扩展文件不可用。")?;
        if !loaded
            .iter()
            .filter_map(|entry| entry["path"].as_str())
            .any(|path| Path::new(path) == canonical)
        {
            return Err(format!(
                "rpi 未加载所选扩展 {}。",
                canonical.file_name().unwrap_or_default().to_string_lossy()
            ));
        }
    }
    Ok(())
}

async fn bounded<T>(
    cancelled: &AtomicBool,
    deadline: tokio::time::Instant,
    work: impl Future<Output = Result<T, String>>,
) -> Result<T, String> {
    tokio::select! {
        biased;
        error = async {
            loop {
                if let Err(error) = check_cancelled(cancelled) { break error; }
                tokio::time::sleep(Duration::from_millis(40)).await;
            }
        } => Err(error),
        _ = tokio::time::sleep_until(deadline) => Err("等待成员回复超时。".into()),
        result = work => result,
    }
}

async fn selection(
    profile: &RuntimeProfile,
    executable: &Path,
    project: &Path,
    temporary: &Path,
) -> Result<ResourceSelection, String> {
    let mut extensions = Vec::new();
    for resource in &profile.extensions {
        extensions.extend(inspect(executable, project, "extension", "extensions", resource).await?);
    }
    let mut skills = Vec::new();
    for resource in &profile.skills {
        skills.extend(inspect(executable, project, "skill", "skills", resource).await?);
    }
    let mut instructions = Vec::new();
    if let Some(prompt) = &profile.prompt {
        let path = temporary.join("member-instructions.md");
        std::fs::write(&path, prompt).map_err(|error| format!("无法保存成员提示词：{error}"))?;
        instructions.push(path.to_str().ok_or("临时路径无法编码为 UTF-8。")?.into());
    }
    Ok(ResourceSelection {
        version: 1,
        main_package: profile.package.clone(),
        skills,
        extensions,
        instructions,
        tools: if profile.tools.is_empty() {
            ResourceTools::None {}
        } else {
            ResourceTools::Only {
                names: profile.tools.clone(),
            }
        },
    })
}

async fn inspect(
    executable: &Path,
    project: &Path,
    kind: &str,
    paths: &str,
    resource: &ResourceRef,
) -> Result<Vec<String>, String> {
    let scope = scope_name(resource.scope);
    let result = background_command(executable)
        .current_dir(project)
        .args([kind, "inspect", &resource.name, "--scope", scope])
        .stdin(Stdio::null())
        .stderr(Stdio::null())
        .output()
        .await
        .map_err(|error| format!("无法查询 rpi 资源：{error}"))?;
    let unavailable = || {
        format!(
            "无法使用 {scope}:{}，请在 WorkrPi 的资源目录检查已安装的 {kind}。",
            resource.name
        )
    };
    if !result.status.success() {
        return Err(unavailable());
    }
    let value: Value = serde_json::from_slice(&result.stdout).map_err(|_| unavailable())?;
    let row = &value["data"]["resources"][0];
    if value["success"] != true
        || row["installed"] != true
        || row["scope"] != scope
        || row["name"] != resource.name
        || row["recordedDigest"]
            .as_str()
            .zip(row["observed"]["sha256"].as_str())
            .is_none_or(|(expected, actual)| expected != actual)
    {
        return Err(unavailable());
    }
    row["selectable"][paths]
        .as_array()
        .filter(|items| !items.is_empty())
        .ok_or_else(unavailable)?
        .iter()
        .map(|item| item.as_str().map(str::to_owned).ok_or_else(unavailable))
        .collect()
}

async fn run_prompt(
    child: &HostSession,
    action: &Action<'_>,
    tool_call_id: &str,
    input: String,
    mut progress: impl FnMut(&str),
) -> Result<String, String> {
    let mut run = child.begin_prompt(input).await?;
    let mut text = String::new();
    loop {
        let event = run
            .events
            .recv()
            .await
            .map_err(|e| format!("读取成员会话事件失败：{e}"))?;
        if event["type"] == "ui_dialog_request" {
            relay_dialog(child, action, tool_call_id, &event).await?;
        }
        let update = run.tracker.observe(&event, false);
        let before = text.len();
        for delta in update.deltas {
            if delta["kind"] == "text"
                && let Some(chunk) = delta["text"].as_str()
                && text.len() < crate::chat::MAX_REPLY_BYTES
            {
                text.push_str(chunk);
                text = clipped(&text, crate::chat::MAX_REPLY_BYTES);
            }
        }
        if text.len() != before {
            progress(&text);
        }
        if let Some(outcome) = update.outcome {
            match outcome? {
                RunOutcome::Completed | RunOutcome::TokenLimit if !text.trim().is_empty() => {
                    return Ok(text);
                }
                RunOutcome::Cancelled => return Err("成员运行已取消。".into()),
                _ => return Err("成员返回了空回复。".into()),
            }
        }
    }
}

struct Dialog<'a> {
    action: &'a Action<'a>,
    id: String,
}

impl<'a> Dialog<'a> {
    fn open(action: &'a Action<'a>, tool_call_id: &str, ui: Value) -> Result<Self, String> {
        let id = format!("agent-group-chat-{}", Uuid::new_v4());
        action(
            RuntimeActionId::UiDialog,
            json!({"op":"open","requestId":id,"toolCallId":tool_call_id,"ui":ui}),
        )?;
        Ok(Self { action, id })
    }

    fn answer(&self) -> Result<Option<Value>, String> {
        let result = (self.action)(
            RuntimeActionId::UiDialog,
            json!({"op":"poll","requestId":self.id}),
        )?;
        match result["status"].as_str() {
            Some("pending") => Ok(None),
            Some("answered") => Ok(Some(result["answer"].clone())),
            _ => Err("宿主对话框已取消。".into()),
        }
    }
}

impl Drop for Dialog<'_> {
    fn drop(&mut self) {
        for op in ["cancel", "forget"] {
            let _ = (self.action)(
                RuntimeActionId::UiDialog,
                json!({"op":op,"requestId":self.id}),
            );
        }
    }
}

pub(crate) fn approve(
    action: &Action<'_>,
    tool_call_id: &str,
    cancelled: &AtomicBool,
    members: &str,
) -> Result<(), String> {
    let dialog = Dialog::open(action, tool_call_id, json!({
        "purpose":"permission", "kind":"confirm", "question":format!("允许这些群成员使用指定的可执行资源和工具？\n{members}"),
        "options":[{"title":"允许","permission":"allow_once"},{"title":"拒绝","permission":"reject_once"}],
    })).map_err(|e| format!("无法在当前宿主确认成员运行权限：{e}"))?;
    let deadline = std::time::Instant::now() + Duration::from_secs(180);
    loop {
        check_cancelled(cancelled)?;
        if let Some(answer) = dialog.answer()? {
            if answer == true || answer["value"] == "允许" || answer["values"][0] == "允许" {
                return Ok(());
            }
            return Err("已取消成员可执行资源配置。".into());
        }
        if std::time::Instant::now() >= deadline {
            return Err("等待成员配置确认超时。".into());
        }
        std::thread::sleep(Duration::from_millis(50));
    }
}

async fn relay_dialog(
    child: &HostSession,
    action: &Action<'_>,
    tool_call_id: &str,
    event: &Value,
) -> Result<(), String> {
    let dialog = Dialog::open(action, tool_call_id, event["ui"].clone());
    let answer = match dialog {
        Ok(dialog) => loop {
            match dialog.answer() {
                Ok(Some(answer)) => break Some(answer),
                Ok(None) => tokio::time::sleep(Duration::from_millis(50)).await,
                Err(_) => break None,
            }
        },
        Err(_) => None,
    };
    let mut response = json!({"type":"ui_dialog_response","requestId":event["requestId"]});
    match answer {
        Some(answer) => response["answer"] = answer,
        None => response["cancelled"] = json!(true),
    }
    child.notify(response).await
}
