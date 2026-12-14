#![forbid(unsafe_code)]

mod flow;

use std::ffi::c_void;
use std::sync::atomic::AtomicBool;
use std::sync::{Arc, Mutex};
use std::thread::{self, JoinHandle};

use rpi_plugin_sdk::handles::ToolHandles;
use rpi_plugin_sdk::{
    FreeStringFn, RuntimeActionFn, RuntimeActionId, StableToolSchema, StbString, StbStringRef,
    StepHandle, StepResult, ToolPartialCb,
};
use serde_json::{Value, json};

const TOOL: &str = "agent_flow";
const DESCRIPTION: &str = "WorkrPi rpi-agent-flow. For a split request, design a plan and call with action=plan to preview only. Use action=run only when the user requests execution. Keep goal and tasks self-contained. Dependencies are 1-based earlier task numbers. Assign disjoint files for parallel writes. Use read mode unless the user explicitly requests workspace mode. Inspect every result and verify before claiming success.";
const PARAMETERS: &str = r#"{
  "type":"object", "additionalProperties":false, "required":["action","goal","tasks","parallel","mode"],
  "properties":{
    "action":{"type":"string","enum":["plan","run"]},
    "goal":{"type":"string","description":"Shared objective. Keep the whole plan under 2400 UTF-8 bytes of compact JSON."},
    "parallel":{"type":"integer","minimum":1,"maximum":6},
    "mode":{"type":"string","enum":["read","workspace"],"description":"read permits only read. workspace uses parent tools in the same checkout."},
    "tasks":{"type":"array","minItems":1,"maxItems":8,"items":{
      "type":"object","additionalProperties":false,"required":["role","task","deps"],
      "properties":{
        "role":{"type":"string","description":"Short agent name up to 48 UTF-8 bytes"},
        "task":{"type":"string","description":"Scope, file ownership and acceptance check"},
        "deps":{"type":"array","uniqueItems":true,"items":{"type":"integer","minimum":1,"maximum":7}}
      }
    }}
  }
}"#;

#[derive(Clone, Copy)]
struct HostFunctions {
    runtime_action: RuntimeActionFn,
    free_string: FreeStringFn,
}

// Only process-wide function pointers live here. The worker's capability belongs to its call.
static HOST: Mutex<Option<HostFunctions>> = Mutex::new(None);
static JOBS: ToolHandles<Job> = ToolHandles::new();

type Progress = Arc<Mutex<Option<String>>>;
type Worker = JoinHandle<Result<String, String>>;

struct Job {
    progress: Progress,
    worker: Option<Result<Worker, String>>,
}

struct Invocation {
    host: HostFunctions,
    handle: usize,
    key: String,
}

impl Invocation {
    fn from_params(metadata: &Value) -> Result<Self, String> {
        if metadata["independentRun"] == true {
            return Err("并行任务只能从主会话调用。".into());
        }
        let handle = metadata["runtimeHandle"]
            .as_u64()
            .and_then(|handle| usize::try_from(handle).ok())
            .filter(|handle| *handle != 0);
        let key = metadata["runtimeKey"]
            .as_str()
            .filter(|key| !key.is_empty());
        let (Some(handle), Some(key)) = (handle, key) else {
            return Err("当前宿主缺少工具调用能力，请使用支持 IndependentRun 的 rpi。".into());
        };
        let host = HOST
            .lock()
            .unwrap_or_else(|error| error.into_inner())
            .ok_or("并行任务宿主尚未初始化。")?;
        Ok(Self {
            host,
            handle,
            key: key.into(),
        })
    }

    fn action(&self, id: RuntimeActionId, mut args: Value) -> Result<Value, String> {
        args["__rpiRuntimeKey"] = json!(self.key);
        let mut out = StbString::empty();
        let rc = (self.host.runtime_action)(
            id.into(),
            StbStringRef::from_str(&args.to_string()),
            &mut out,
            self.handle as *mut c_void,
        );
        let text = rpi_plugin_sdk::stb_take!(out, Some(self.host.free_string));
        let response: Value = serde_json::from_str(&text)
            .map_err(|error| format!("{id:?} 返回无效响应（状态码 {rc}）: {error}"))?;
        if rc == 0 {
            return Ok(response);
        }
        Err(response["error"]
            .as_str()
            .unwrap_or("宿主调用失败")
            .to_owned())
    }
}

rpi_plugin_sdk::execute_handler! {
    fn execute(_id, args) {
        start(args.to_string_lossy())
    }
}

fn start(args: String) -> StepHandle {
    let progress = Progress::default();
    let cancelled = Arc::new(AtomicBool::new(false));
    let worker = (|| {
        let mut params: Value =
            serde_json::from_str(&args).map_err(|error| format!("无效的并行任务参数: {error}"))?;
        let metadata = params
            .as_object_mut()
            .and_then(|params| params.remove("__rpi"))
            .ok_or("当前宿主缺少工具调用能力。")?;
        let invocation = Invocation::from_params(&metadata)?;
        let plan = flow::parse(params)?;
        let updates = progress.clone();
        let stop = cancelled.clone();
        thread::Builder::new()
            .name("rpi-agent-flow".into())
            .spawn(move || {
                flow::run(
                    plan,
                    &|args| invocation.action(RuntimeActionId::IndependentRun, args),
                    &stop,
                    |snapshot| {
                        *updates.lock().unwrap_or_else(|error| error.into_inner()) = Some(snapshot);
                    },
                )
            })
            .map_err(|error| format!("无法启动并行任务: {error}"))
    })();
    JOBS.insert_with_cancel(
        Job {
            progress,
            worker: Some(worker),
        },
        cancelled,
    )
}

fn tool_result(text: String) -> StbString {
    StbString::from_string(json!({"content":[{"type":"text", "text":text}]}).to_string())
}

extern "C" fn poll(
    handle: StepHandle,
    partial: Option<ToolPartialCb>,
    user: *mut c_void,
) -> StepResult {
    rpi_plugin_sdk::guard(|| {
        let Some(entry) = JOBS.get(handle) else {
            return StepResult::err(StbString::from_string("无效的并行任务调用。".into()));
        };
        let (worker, progress) = {
            let mut job = entry.lock();
            let ready = match &job.worker {
                Some(Ok(worker)) => worker.is_finished(),
                Some(Err(_)) => true,
                None => {
                    return StepResult::err(StbString::from_string("并行任务调用已结束。".into()));
                }
            };
            let progress = job
                .progress
                .lock()
                .unwrap_or_else(|error| error.into_inner())
                .take();
            (if ready { job.worker.take() } else { None }, progress)
        };
        if let (Some(callback), Some(text)) = (partial, progress) {
            callback(tool_result(text), user);
        }
        let result = match worker {
            Some(Ok(worker)) => worker
                .join()
                .unwrap_or_else(|_| Err("并行任务运行异常终止。".into())),
            Some(Err(error)) => Err(error),
            None => return StepResult::pending(StbString::empty()),
        };
        match result {
            Ok(text) => StepResult::done(tool_result(text)),
            Err(error) => StepResult::err(StbString::from_string(error)),
        }
    })
    .unwrap_or_else(|_| StepResult::err(StbString::from_string("并行任务进度处理失败。".into())))
}

extern "C" fn cancel(handle: StepHandle) {
    JOBS.cancel(handle);
}

extern "C" fn destroy(handle: StepHandle) {
    JOBS.cancel(handle);
    if let Some(entry) = JOBS.remove(handle) {
        let worker = entry.lock().worker.take();
        if let Some(Ok(worker)) = worker {
            // Keep the DLL and invocation alive until disposal completes.
            let _ = worker.join();
        }
    }
}

rpi_plugin_sdk::export_plugin!(|api| {
    let Some(register) = api.register_tool else {
        return 1;
    };
    *HOST.lock().unwrap_or_else(|error| error.into_inner()) = Some(HostFunctions {
        runtime_action: api.runtime_action,
        free_string: api.free_string,
    });
    let schema = StableToolSchema {
        name: StbString::from_string(TOOL.into()),
        description: StbString::from_string(DESCRIPTION.into()),
        parameters: StbString::from_string(PARAMETERS.into()),
    };
    register(
        &schema,
        execute,
        poll,
        cancel,
        destroy,
        rpi_plugin_sdk::callbacks::free_string,
    )
});
