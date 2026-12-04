use std::{
    collections::{HashMap, HashSet},
    fs,
    path::{Path, PathBuf},
};

use chrono::Local;
use serde_json::Value;
use token_usage_core::{NodeReport, Range, summarize};

use crate::{Context, Result, io, short, split, state};

const MAX_HISTORY: u64 = 32 * 1024 * 1024;

fn storage_root(context: &Context) -> Result<PathBuf> {
    let agent = std::env::var_os("RPI_CODING_AGENT_DIR")
        .map(PathBuf::from)
        .or_else(|| {
            std::env::var_os("USERPROFILE")
                .or_else(|| std::env::var_os("HOME"))
                .map(|root| PathBuf::from(root).join(".rpi/agent"))
        });
    let mut configured = None;
    if let Some(agent) = agent {
        let config = agent.join("settings.json");
        match config.symlink_metadata() {
            Ok(_) => {
                let settings: Value =
                    serde_json::from_str(&state::bounded(&config, 1024 * 1024)?).map_err(io)?;
                if !settings["sessionDir"].is_null() {
                    configured = Some(PathBuf::from(
                        settings["sessionDir"]
                            .as_str()
                            .ok_or("不支持的会话目录配置。")?,
                    ));
                }
            }
            Err(error) if error.kind() == std::io::ErrorKind::NotFound => {}
            Err(error) => return Err(io(error)),
        }
    }
    let directory = configured
        .or_else(|| std::env::var_os("RPI_CODING_AGENT_SESSION_DIR").map(PathBuf::from))
        .unwrap_or_else(|| PathBuf::from(".rpi/sessions"));
    context
        .root
        .join(directory)
        .canonicalize()
        .map_err(|_| "当前会话尚未生成本机历史。".into())
}

fn locate(context: &Context) -> Result<PathBuf> {
    let id = &context.session;
    if id.is_empty()
        || id.len() > 128
        || !id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || byte == b'-')
    {
        return Err("当前宿主没有提供有效的原生会话 ID。".into());
    }
    let root = storage_root(context)?;
    let suffix = format!("_{id}.jsonl");
    let mut matched = None;
    let mut examined = 0;
    for shelf in fs::read_dir(&root).map_err(io)? {
        examined += 1;
        if examined > 25000 {
            return Err("会话目录扫描已达到限额。".into());
        }
        let shelf = shelf.map_err(io)?;
        if !shelf.file_type().map_err(io)?.is_dir() {
            continue;
        }
        for file in fs::read_dir(shelf.path()).map_err(io)? {
            examined += 1;
            if examined > 25000 {
                return Err("会话目录扫描已达到限额。".into());
            }
            let file = file.map_err(io)?;
            if file.file_name().to_string_lossy().ends_with(&suffix)
                && file.file_type().map_err(io)?.is_file()
                && matched.replace(file.path()).is_some()
            {
                return Err("存在多个同 ID 的本机会话。".into());
            }
        }
    }
    matched.ok_or_else(|| "当前会话尚无可读取的本机历史。".into())
}

fn history(context: &Context) -> Result<Vec<Value>> {
    let snapshot = state::bounded(&locate(context)?, MAX_HISTORY)?;
    branch(&snapshot, context)
}

fn branch(snapshot: &str, context: &Context) -> Result<Vec<Value>> {
    let mut lines = snapshot.split_terminator('\n');
    let header: Value = serde_json::from_str(lines.next().ok_or("会话文件为空。")?).map_err(io)?;
    if header["kind"] != "header" || header["version"] != 4 || header["id"] != context.session {
        return Err("无法核对本机会话格式或身份。".into());
    }
    if header["metadata"]
        .get("rpiNativeDurableHistoryCheckpoint")
        .is_some()
    {
        return Err("此会话使用压缩检查点，当前插件无法完整读取。".into());
    }
    let stored_cwd = header["cwd"].as_str().ok_or("历史缺少项目目录。")?;
    if Path::new(stored_cwd).canonicalize().map_err(io)? != context.root {
        return Err("本机会话历史与当前项目不一致。".into());
    }
    let mut entries = HashMap::new();
    let mut leaf = None;
    let mut lines = lines.peekable();
    while let Some(line) = lines.next() {
        if line.trim().is_empty() {
            continue;
        }
        let event: Value = match serde_json::from_str(line) {
            Ok(event) => event,
            Err(_) if lines.peek().is_none() && !snapshot.ends_with('\n') => break,
            Err(error) => return Err(io(error)),
        };
        match event["kind"].as_str() {
            Some("entry") => {
                let id = event["id"].as_str().ok_or("记录缺少 ID。")?.to_owned();
                if event["lane"] == "main" {
                    leaf = Some(id.clone());
                }
                if entries.insert(id, event).is_some() {
                    return Err("会话历史有重复的记录 ID。".into());
                }
            }
            Some("lane") if event["lane"] == "main" => {
                leaf = event["leafId"].as_str().map(str::to_owned);
            }
            _ => {}
        }
    }
    let mut seen = HashSet::new();
    let mut messages = Vec::new();
    while let Some(id) = leaf {
        if !seen.insert(id.clone()) {
            return Err("会话分支存在循环。".into());
        }
        let record = entries.remove(&id).ok_or("当前历史无法完整恢复此分支。")?;
        if record["type"] == "message" {
            let mut message = record["message"].clone();
            message
                .as_object_mut()
                .ok_or("会话消息不是有效的对象。")?
                .insert("entryId".into(), Value::String(id));
            messages.push(message);
        }
        leaf = record["parentId"].as_str().map(str::to_owned);
    }
    messages.reverse();
    Ok(messages)
}

fn plain(message: &Value) -> String {
    if let Some(text) = message["content"].as_str() {
        return text.into();
    }
    message["content"]
        .as_array()
        .into_iter()
        .flatten()
        .filter(|part| part["type"] == "text")
        .filter_map(|part| part["text"].as_str())
        .collect::<Vec<_>>()
        .join("\n")
}

fn role(message: &Value) -> Option<&'static str> {
    match message["role"].as_str() {
        Some("user") => Some("用户"),
        Some("assistant") => Some("助手"),
        _ => None,
    }
}

pub fn search(context: &Context, query: &str) -> Result<String> {
    if query.is_empty() || query.len() > 256 || query.contains(['\r', '\n']) {
        return Err("用法 /work-search <关键词>。".into());
    }
    let needle = query.to_lowercase();
    let mut snippets = Vec::new();
    let mut found = 0;
    for (index, message) in history(context)?.iter().enumerate().rev() {
        let Some(speaker) = role(message) else {
            continue;
        };
        let text = plain(message);
        let line = text
            .lines()
            .find(|line| line.to_lowercase().contains(&needle));
        if let Some(line) = line {
            found += 1;
            if snippets.len() < 4 {
                // Keep the term visible even if it is near the end of a long line.
                let suffix = line
                    .char_indices()
                    .find_map(|(start, _)| {
                        line[start..]
                            .get(..query.len())
                            .is_some_and(|prefix| prefix.to_lowercase() == needle)
                            .then_some(&line[start..])
                    })
                    .unwrap_or(line);
                snippets.push(format!("#{} {speaker} · {}", index + 1, short(suffix, 65)));
            }
        }
    }
    Ok(format!(
        "当前分支命中 {found} 条消息。\n{}",
        snippets.join("\n")
    ))
}

pub fn notes(context: &Context, args: &str) -> Result<String> {
    let (name, count) = split(args);
    if name.is_empty() {
        return Err("用法 /work-note <便签名> [最近消息条数]。".into());
    }
    if name.len() > 64
        || !name
            .chars()
            .all(|ch| ch.is_alphanumeric() || matches!(ch, '-' | '_'))
    {
        return Err("便签名可用字母、数字、汉字、连字符和下划线。".into());
    }
    let count = if count.is_empty() {
        4
    } else {
        count
            .parse::<usize>()
            .ok()
            .filter(|n| (1..=20).contains(n))
            .ok_or("条数需为 1–20。")?
    };
    let messages = history(context)?;
    let excerpts: Vec<_> = messages
        .iter()
        .rev()
        .filter_map(|message| {
            let speaker = role(message)?;
            let text = plain(message);
            (!text.trim().is_empty()).then(|| format!("## {speaker}\n\n{}\n", short(&text, 5000)))
        })
        .take(count)
        .collect();
    if excerpts.is_empty() {
        return Err("当前分支没有可导出的文字消息。".into());
    }
    let path = state::directory(context)?.join(format!("{name}.md"));
    let body = format!(
        "# {name}\n\n会话 `{}`\n\n{}",
        context.session,
        excerpts
            .iter()
            .rev()
            .cloned()
            .collect::<Vec<_>>()
            .join("\n")
    );
    state::create(&path, &body)?;
    Ok(format!(
        "已将 {} 条真实消息保存到 .rpi/desktop-plugins/{name}.md。",
        excerpts.len()
    ))
}

pub fn cost(context: &Context, args: &str) -> Result<String> {
    if !matches!(args, "" | "status") {
        return Err("用法 /work-cost status。费用取自当前分支的实际用量记录。".into());
    }
    let records = history(context)?;
    let now = Local::now();
    let mut report = NodeReport::default();
    report.add_page(&context.session, "", &records, &now);
    let summary = summarize([("local", &report)], now.date_naive(), Range::Quarter, None);
    let value = summary.totals;
    if value.requests == 0 {
        return Ok("当前分支最近 90 天没有已记录的模型用量。".into());
    }
    let amount = value.cost_usd().map_or_else(
        || "没有已记录金额".into(),
        |usd| format!("已记录费用 USD {usd:.6}"),
    );
    Ok(format!(
        "当前分支最近 90 天 · {} 次\n输入 {:.0} · 缓存命中 {:.0} · 输出 {:.0}\n{} · {} 次记录金额",
        value.requests,
        value.uncached_input,
        value.cache_read,
        value.output,
        amount,
        value.priced_requests
    ))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::json;

    #[test]
    fn reads_the_selected_main_branch_and_ignores_a_torn_tail() {
        let dir = tempfile::tempdir().unwrap();
        let context = Context {
            root: dir.path().canonicalize().unwrap(),
            session: "fixture".into(),
        };
        let records = [
            json!({"kind":"header", "version":4, "id":"fixture", "cwd":context.root}),
            json!({"kind":"entry", "id":"base", "type":"message", "lane":"main",
                   "message":{"role":"user","content":"initial"}}),
            json!({"kind":"entry", "id":"abandoned", "type":"message", "lane":"main", "parentId":"base",
                   "message":{"role":"assistant","content":"must not be shown"}}),
            json!({"kind":"entry", "id":"selected", "type":"message", "lane":"side", "parentId":"base",
                   "message":{"role":"assistant","content":"selected answer"}}),
            json!({"kind":"lane", "lane":"main", "leafId":"selected"}),
        ];
        let snapshot = records
            .iter()
            .map(Value::to_string)
            .collect::<Vec<_>>()
            .join("\n");
        let entries = branch(&format!("{snapshot}\n{{\"kind\":"), &context).unwrap();
        assert_eq!(
            entries.iter().map(plain).collect::<Vec<_>>(),
            ["initial", "selected answer"]
        );
        let moved =
            format!("{snapshot}\n{{\"kind\":\"lane\",\"lane\":\"main\",\"leafId\":null}}\n");
        assert!(branch(&moved, &context).unwrap().is_empty());
    }
}
