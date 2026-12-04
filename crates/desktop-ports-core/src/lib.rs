//! WorkrPi ports backed by native command callbacks and per-project state.
#![forbid(unsafe_code)]

mod git;
mod markdown;
mod sessions;
mod state;
mod taskboard;
mod timer;

use rpi_plugin_sdk::{FreeStringFn, RuntimeActionFn, RuntimeActionId, StbString, StbStringRef};
use serde_json::{Value, json};
use std::{ffi::c_void, path::PathBuf};

type Result<T> = std::result::Result<T, String>;

pub use rpi_plugin_sdk as sdk;

#[derive(Clone, Copy)]
pub struct Runtime {
    pub action: RuntimeActionFn,
    pub free: FreeStringFn,
}

impl Runtime {
    fn context(self, user: *mut c_void) -> Result<Context> {
        if user.is_null() {
            return Err("此命令需要 WorkrPi 原生会话。".into());
        }
        let mut output = StbString::empty();
        let rc = (self.action)(
            RuntimeActionId::GetExecutionContext.into(),
            StbStringRef::from_str("{}"),
            &mut output,
            user,
        );
        let answer = rpi_plugin_sdk::stb_take!(output, Some(self.free));
        if rc != 0 {
            return Err("无法读取当前 WorkrPi 会话的工作区。".into());
        }
        let value: Value = serde_json::from_str(&answer).map_err(io)?;
        let root = value["cwd"].as_str().ok_or("宿主未提供项目目录。")?;
        let root = PathBuf::from(root).canonicalize().map_err(io)?;
        Ok(Context {
            root,
            session: value["sessionId"].as_str().unwrap_or_default().into(),
        })
    }
}

struct Context {
    root: PathBuf,
    session: String,
}

#[derive(Clone, Copy)]
pub enum Port {
    Tasks,
    Notes,
    Markdown,
    Git,
    Cost,
    Search,
    Timer,
}

pub fn run(port: Port, runtime: Option<Runtime>, input: &str, user: *mut c_void) -> String {
    let result = (|| {
        let runtime = runtime.ok_or("原生插件尚未加载。")?;
        let context = runtime.context(user)?;
        let request: Value = serde_json::from_str(input).map_err(io)?;
        let args = request["args"].as_str().unwrap_or_default().trim();
        match port {
            Port::Tasks => taskboard::run(&context, args),
            Port::Notes => sessions::notes(&context, args),
            Port::Markdown => markdown::run(&context, args),
            Port::Git => git::run(&context, args),
            Port::Cost => sessions::cost(&context, args),
            Port::Search => sessions::search(&context, args),
            Port::Timer => timer::run(&context, args),
        }
    })();
    result.unwrap_or_else(|error| format!("操作未完成：{error}"))
}

fn io(error: impl std::fmt::Display) -> String {
    error.to_string()
}

fn split(input: &str) -> (&str, &str) {
    input
        .split_once(char::is_whitespace)
        .map_or((input, ""), |(verb, args)| (verb, args.trim_start()))
}

fn short(text: &str, max_chars: usize) -> String {
    let mut chars = text.chars();
    let mut result = chars.by_ref().take(max_chars).collect::<String>();
    if chars.next().is_some() {
        result.push('…');
    }
    result
}

#[macro_export]
macro_rules! native_port {
    ($port:ident, $name:literal, $description:literal) => {
        use std::sync::OnceLock;
        use $crate::sdk::{self, StbStringRef};

        static RUNTIME: OnceLock<$crate::Runtime> = OnceLock::new();

        sdk::string_handler! {
            fn handle(input, output, user) {
                let message = $crate::run(
                    $crate::Port::$port,
                    RUNTIME.get().copied(),
                    input,
                    user,
                );
                // RPC sends this string verbatim to WorkrPi's command notice.
                i32::from(!output.write($crate::command_output(&message)))
            }
        }

        sdk::export_plugin!(|api| {
            let Some(register) = api.register_command else {
                return 1;
            };
            let _ = RUNTIME.set($crate::Runtime {
                action: api.runtime_action,
                free: api.free_string,
            });
            register(
                StbStringRef::from_str($name),
                StbStringRef::from_str($description),
                handle,
            )
        });
    };
}

pub fn command_output(message: &str) -> String {
    json!(message).to_string()
}
