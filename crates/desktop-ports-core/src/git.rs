use std::{
    io::Read,
    process::{Command, Stdio},
};

use crate::{Context, Result, io, short};

pub fn run(context: &Context, args: &str) -> Result<String> {
    let params: &[&str] = match args {
        "" | "status" => &["status", "--short", "--branch", "--untracked-files=normal"],
        "log" => &["log", "-8", "--format=%h %s", "--no-show-signature"],
        "diff" => &["diff", "--stat", "--no-ext-diff", "--no-textconv"],
        "staged" => &[
            "diff",
            "--cached",
            "--stat",
            "--no-ext-diff",
            "--no-textconv",
        ],
        _ => return Err("用法 /work-git status、log、diff 或 staged。".into()),
    };
    let mut process = Command::new("git")
        .args(["--no-pager", "-c", "core.fsmonitor=false"])
        .args(params)
        .env("GIT_OPTIONAL_LOCKS", "0")
        .env("GIT_TERMINAL_PROMPT", "0")
        .current_dir(&context.root)
        .stdin(Stdio::null())
        .stdout(Stdio::piped())
        .stderr(Stdio::null())
        .spawn()
        .map_err(io)?;
    let mut bytes = Vec::new();
    let output = process.stdout.take().ok_or("Git 输出不可用。")?;
    let read = output.take(8193).read_to_end(&mut bytes);
    let clipped = bytes.len() > 8192;
    if clipped || read.is_err() {
        let _ = process.kill();
    }
    let status = process.wait().map_err(io)?;
    read.map_err(io)?;
    if !clipped && !status.success() {
        return Err("Git 读取失败。请检查当前目录的仓库和本机 Git 配置。".into());
    }
    let text = String::from_utf8_lossy(&bytes);
    let text = text.trim();
    Ok(if text.is_empty() {
        "当前视图无内容。".into()
    } else {
        short(text, 300)
    })
}
