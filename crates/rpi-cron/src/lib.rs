//! Native CLI entry point for the cron scheduler.

#![forbid(unsafe_code)]

mod config;
mod runner;
mod scheduler;

use rpi_plugin_sdk::{EventTag, PluginApi, RuntimeActionId, StablePluginEvent, StbStringRef};
use scheduler::Mode;
use serde_json::{Value, json};
use std::{
    ffi::c_void,
    path::PathBuf,
    sync::{
        Arc, Mutex,
        atomic::{AtomicUsize, Ordering},
    },
    thread,
};
use tokio::sync::watch;

type Result<T> = std::result::Result<T, Box<dyn std::error::Error + Send + Sync>>;

static OWNER: Mutex<Option<Arc<Owner>>> = Mutex::new(None);
static NEXT_TOKEN: AtomicUsize = AtomicUsize::new(1);

struct Owner {
    token: usize,
    host: PluginApi,
    stop: watch::Sender<bool>,
    worker: Mutex<Option<thread::JoinHandle<()>>>,
}

fn action(host: &PluginApi, id: RuntimeActionId, args: Value) -> Option<Value> {
    let (code, body) = rpi_plugin_sdk::call_action!(*host, id, &args.to_string());
    (code == 0)
        .then(|| serde_json::from_str(&body).ok())
        .flatten()
}

fn flag(host: &PluginApi, name: &str) -> Value {
    action(host, RuntimeActionId::GetCliFlag, json!({"name": name}))
        .and_then(|result| result.get("value").cloned())
        .unwrap_or(Value::Null)
}

fn enabled(value: &Value) -> bool {
    value.as_bool().unwrap_or_else(|| {
        value
            .as_str()
            .is_some_and(|text| !text.is_empty() && !text.eq_ignore_ascii_case("false"))
    })
}

fn launch(host: &PluginApi) -> Result<(PathBuf, Mode)> {
    for other in [
        "http",
        "webserver",
        "web",
        "webui",
        "server",
        "acp",
        "mcp",
        "node",
    ] {
        if enabled(&flag(host, other)) {
            return Err(format!("--cron cannot be combined with --{other}").into());
        }
    }
    let path = match flag(host, "cron") {
        Value::String(path)
            if !path.is_empty()
                && !path.eq_ignore_ascii_case("true")
                && !path.eq_ignore_ascii_case("false") =>
        {
            PathBuf::from(path)
        }
        _ => PathBuf::from(".rpi/cron.json"),
    };
    let list = enabled(&flag(host, "cron-list"));
    let job = flag(host, "cron-run");
    let mode = match (list, job) {
        (false, Value::String(id)) => Mode::Run(id),
        (true, Value::Null | Value::Bool(false)) => Mode::List,
        (false, Value::Null | Value::Bool(false)) => Mode::Serve,
        (true, _) => return Err("choose either --cron-list or --cron-run=JOB".into()),
        (false, _) => return Err("--cron-run requires a job id".into()),
    };
    Ok((path, mode))
}

fn owner(context: *mut c_void) -> Option<Arc<Owner>> {
    OWNER
        .lock()
        .unwrap_or_else(|error| error.into_inner())
        .as_ref()
        .filter(|owner| owner.token == context as usize)
        .cloned()
}

fn finish(host: &PluginApi, code: i32) {
    action(
        host,
        RuntimeActionId::StdioLifecycle,
        json!({"op": "finish", "exitCode": code}),
    );
}

extern "C" fn start(_: StablePluginEvent, context: *mut c_void) -> i32 {
    rpi_plugin_sdk::guard_or(1, || {
        let Some(owner) = owner(context) else {
            return 0;
        };
        let mut worker = owner
            .worker
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        if worker.is_some() || *owner.stop.borrow() {
            return 0;
        }
        let (path, mode) = match launch(&owner.host) {
            Ok(options) => options,
            Err(error) => {
                eprintln!("[rpi-cron] {error}");
                finish(&owner.host, 2);
                return 0;
            }
        };
        let host = owner.host;
        let stop = owner.stop.clone();
        match thread::Builder::new()
            .name("rpi-cron".into())
            .spawn(move || {
                let code = rpi_plugin_sdk::guard_or(1, || {
                    let result = tokio::runtime::Builder::new_current_thread()
                        .enable_all()
                        .build()
                        .map_err(Into::into)
                        .and_then(|runtime| runtime.block_on(scheduler::run(path, mode, stop)));
                    result.unwrap_or_else(|error| {
                        eprintln!("[rpi-cron] {error}");
                        1
                    })
                });
                finish(&host, code);
            }) {
            Ok(thread) => *worker = Some(thread),
            Err(error) => {
                eprintln!("[rpi-cron] cannot start scheduler: {error}");
                finish(&host, 1);
            }
        }
        0
    })
}

extern "C" fn begin_shutdown(context: *mut c_void) {
    rpi_plugin_sdk::guard_or((), || {
        if let Some(owner) = owner(context) {
            owner.stop.send_replace(true);
        }
    });
}

extern "C" fn finish_shutdown(context: *mut c_void) -> i32 {
    rpi_plugin_sdk::guard_or(1, || {
        let Some(owner) = owner(context) else {
            return 0;
        };
        owner.stop.send_replace(true);
        let mut worker = owner
            .worker
            .lock()
            .unwrap_or_else(|error| error.into_inner());
        if let Some(thread) = worker.take() {
            let _ = thread.join();
        }
        let mut slot = OWNER.lock().unwrap_or_else(|error| error.into_inner());
        if slot
            .as_ref()
            .is_some_and(|current| current.token == owner.token)
        {
            *slot = None;
        }
        0
    })
}

extern "C" fn stop(_: StablePluginEvent, context: *mut c_void) -> i32 {
    // The CLI can exit as soon as shutdown hooks return. Persist cancelled
    // runs here, while the host still has a chance to wait for the worker.
    finish_shutdown(context)
}

fn register(api: &PluginApi) -> i32 {
    let Some(register_flag) = api.register_flag else {
        return 1;
    };
    for (name, description) in [
        ("cron", "Run scheduled jobs; optional path to a JSON config"),
        ("cron-list", "List schedules and latest results for --cron"),
        ("cron-run", "Run a named job immediately using --cron"),
    ] {
        let code = register_flag(
            StbStringRef::from_str(name),
            StbStringRef::from_str(description),
        );
        if code != 0 {
            return code;
        }
    }
    if !["cron", "cron-list", "cron-run"]
        .into_iter()
        .any(|name| enabled(&flag(api, name)))
    {
        return 0;
    }
    let (Some(lifecycle), Some(handler), Some(declare)) = (
        api.register_plugin_lifecycle,
        api.register_event_handler,
        api.declare,
    ) else {
        eprintln!("[rpi-cron] this rpi host does not support native scheduler lifecycle hooks");
        return 1;
    };
    if action(
        api,
        RuntimeActionId::StdioLifecycle,
        json!({"op": "status"}),
    )
    .is_none()
    {
        return 1;
    }
    #[allow(deprecated)] // `try_update` is newer than the workspace MSRV.
    let Ok(token) = NEXT_TOKEN.fetch_update(Ordering::Relaxed, Ordering::Relaxed, |token| {
        token.checked_add(1)
    }) else {
        return 1;
    };
    let context = token as *mut c_void;
    let code = lifecycle(begin_shutdown, finish_shutdown, context);
    if code != 0 {
        return code;
    }
    for (tag, callback) in [
        (
            EventTag::SessionStart,
            start as rpi_plugin_sdk::EventHandlerFn,
        ),
        (EventTag::SessionShutdown, stop),
    ] {
        let code = handler(tag, callback, context);
        if code != 0 {
            return code;
        }
    }
    let mut slot = OWNER.lock().unwrap_or_else(|error| error.into_inner());
    if slot.is_some() {
        return 1;
    }
    let code = declare(StbStringRef::from_str(r#"{"ownsStdio":true}"#));
    if code != 0 {
        return code;
    }
    *slot = Some(Arc::new(Owner {
        token,
        host: *api,
        stop: watch::channel(false).0,
        worker: Mutex::new(None),
    }));
    0
}

rpi_plugin_sdk::export_plugin!(register);
