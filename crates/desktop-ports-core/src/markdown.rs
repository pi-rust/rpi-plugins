use crate::{Context, Result, short, split, state};
use serde_json::Value;

pub fn run(context: &Context, args: &str) -> Result<String> {
    let (action, rest) = split(args);
    match action {
        "show" => {
            let path = state::project_file(context, rest)?;
            let text = state::bounded(&path, 1024 * 1024)?;
            let outline = text.lines().filter(|line| {
                let depth = line.bytes().take_while(|byte| *byte == b'#').count();
                (1..=6).contains(&depth) && line.as_bytes().get(depth) == Some(&b' ')
            }).take(8).collect::<Vec<_>>().join("\n");
            Ok(format!("{} · {} 行\n{}", short(rest, 65), text.lines().count(),
                short(if outline.is_empty() { &text } else { &outline }, 240)))
        }
        "new" => {
            let input: Value = serde_json::from_str(rest).map_err(|_| "请输入包含 path 和 text 的 JSON。")?;
            let name = input["path"].as_str().ok_or("缺少 path。")?;
            let body = input["text"].as_str().ok_or("缺少 text。")?;
            if body.len() > 128 * 1024 {
                return Err("Markdown 超过 128 KiB。".into());
            }
            state::create(&state::project_file(context, name)?, body)?;
            Ok(format!("已新建 {}。可在 WorkrPi 的项目文件面板打开编辑。", short(name, 100)))
        }
        _ => Err("用法 /work-markdown show <相对路径> 或 new {\"path\":\"note.md\",\"text\":\"# 标题\"}。".into()),
    }
}
