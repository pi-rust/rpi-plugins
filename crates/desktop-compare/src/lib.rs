//! Compare two variants with isolated, invocation-scoped rpi runs.
#![forbid(unsafe_code)]

use std::{
    ffi::c_void,
    sync::{
        Arc, OnceLock,
        atomic::{AtomicBool, Ordering},
    },
    thread::{self, JoinHandle},
    time::{Duration, Instant},
};

use rpi_plugin_sdk::{
    FreeStringFn, RuntimeActionFn, RuntimeActionId, StableToolSchema, StbString, StbStringRef,
    StepHandle, StepResult, ToolPartialCb, handles::ToolHandles,
};
use serde_json::{Value, json};

type Result<T> = std::result::Result<T, String>;
type Worker = JoinHandle<Result<String>>;
static HOST: OnceLock<(RuntimeActionFn, FreeStringFn)> = OnceLock::new();
static JOBS: ToolHandles<Option<Result<Worker>>> = ToolHandles::new();

struct Invocation {
    handle: usize,
    key: String,
}

impl Invocation {
    fn call(&self, mut args: Value) -> Result<Value> {
        let (action, free) = HOST.get().copied().ok_or("宿主未初始化。")?;
        args["__rpiRuntimeKey"] = json!(self.key);
        let mut output = StbString::empty();
        let status = action(
            RuntimeActionId::IndependentRun.into(),
            StbStringRef::from_str(&args.to_string()),
            &mut output,
            self.handle as *mut c_void,
        );
        let text = rpi_plugin_sdk::stb_take!(output, Some(free));
        let json: Value = serde_json::from_str(&text).map_err(|_| "运行接口未返回有效状态。")?;
        if status == 0 {
            Ok(json)
        } else {
            Err(json["error"]
                .as_str()
                .unwrap_or("宿主拒绝独立运行。")
                .into())
        }
    }
}

struct Run<'a> {
    host: &'a Invocation,
    id: String,
}

impl Run<'_> {
    fn result(&self) -> Result<Option<String>> {
        let response = self.host.call(json!({"op":"poll","runId":self.id}))?;
        match response["status"].as_str() {
            Some("running") => Ok(None),
            Some("done") if response["result"]["status"] == "completed" => {
                let text = response["result"]["text"]
                    .as_str()
                    .ok_or("模型未返回文字。")?;
                Ok(Some(text.chars().take(3000).collect()))
            }
            _ => Err(response["result"]["error"]
                .as_str()
                .or_else(|| response["error"].as_str())
                .unwrap_or("独立运行未完成。")
                .into()),
        }
    }
}

impl Drop for Run<'_> {
    fn drop(&mut self) {
        let _ = self.host.call(json!({"op":"dispose","runId":self.id}));
    }
}

fn start<'a>(host: &'a Invocation, task: &str, variant: &str) -> Result<Run<'a>> {
    let response = host.call(json!({
        "op":"start", "input":format!("任务\n{task}\n\n本次作答要求\n{variant}"),
        "tools":[], "maxTurns":1, "timeoutSeconds":90
    }))?;
    Ok(Run {
        host,
        id: response["runId"]
            .as_str()
            .ok_or("宿主未返回运行 ID。")?
            .into(),
    })
}

fn compare(host: Invocation, variants: [String; 3], stop: &AtomicBool) -> Result<String> {
    let [task, first, second] = variants;
    let a = start(&host, &task, &first)?;
    let b = start(&host, &task, &second)?;
    let deadline = Instant::now() + Duration::from_secs(93);
    let mut outputs: [Option<String>; 2] = [None, None];
    loop {
        if stop.load(Ordering::Acquire) || Instant::now() >= deadline {
            return Err("对比已取消或超过时限。".into());
        }
        for (output, run) in outputs.iter_mut().zip([&a, &b]) {
            if output.is_none() {
                *output = run.result()?;
            }
        }
        if let [Some(first), Some(second)] = &outputs {
            return Ok(format!("## 版本 A\n\n{first}\n\n## 版本 B\n\n{second}"));
        }
        thread::sleep(Duration::from_millis(25));
    }
}

fn worker(input: &str, cancelled: Arc<AtomicBool>) -> Result<Worker> {
    let args: Value = serde_json::from_str(input).map_err(|_| "对比参数不是有效的 JSON。")?;
    let context = &args["__rpi"];
    if context["independentRun"] == true {
        return Err("请从 WorkrPi 的主会话发起对比。".into());
    }
    let handle = context["runtimeHandle"]
        .as_u64()
        .and_then(|n| usize::try_from(n).ok())
        .filter(|n| *n != 0)
        .ok_or("此会话不支持独立运行。")?;
    let key = context["runtimeKey"]
        .as_str()
        .filter(|s| !s.is_empty())
        .ok_or("宿主未授权对比运行。")?;
    let mut variants = [String::new(), String::new(), String::new()];
    for (dest, name) in variants.iter_mut().zip(["task", "variantA", "variantB"]) {
        *dest = args[name]
            .as_str()
            .map(str::trim)
            .filter(|s| !s.is_empty() && s.len() <= 6000)
            .ok_or_else(|| format!("需要有效的 {name} 内容。"))?
            .into();
    }
    let host = Invocation {
        handle,
        key: key.into(),
    };
    thread::Builder::new()
        .name("workrpi-response-compare".into())
        .spawn(move || compare(host, variants, &cancelled))
        .map_err(|e| e.to_string())
}

rpi_plugin_sdk::execute_handler! {
    fn execute(_id, input) {
        let cancelled = Arc::new(AtomicBool::new(false));
        JOBS.insert_with_cancel(Some(worker(&input.to_string_lossy(), cancelled.clone())), cancelled)
    }
}

extern "C" fn poll(
    handle: StepHandle,
    _partial: Option<ToolPartialCb>,
    _user: *mut c_void,
) -> StepResult {
    rpi_plugin_sdk::guard(|| {
        let Some(entry) = JOBS.get(handle) else {
            return StepResult::err(StbString::from_string("找不到对比运行。".into()));
        };
        let mut guard = entry.lock();
        if guard
            .as_ref()
            .is_some_and(|work| work.as_ref().is_ok_and(|worker| !worker.is_finished()))
        {
            return StepResult::pending(StbString::empty());
        }
        let Some(job) = guard.take() else {
            return StepResult::err(StbString::from_string("对比已经结束。".into()));
        };
        drop(guard);
        let result = job.and_then(|worker| {
            worker
                .join()
                .unwrap_or_else(|_| Err("对比运行异常结束。".into()))
        });
        match result {
            Ok(text) => StepResult::done(StbString::from_string(
                json!({"content":[{"type":"text","text":text}]}).to_string(),
            )),
            Err(error) => StepResult::err(StbString::from_string(error)),
        }
    })
    .unwrap_or_else(|_| StepResult::err(StbString::from_string("对比回调失败。".into())))
}

extern "C" fn cancel(handle: StepHandle) {
    JOBS.cancel(handle);
}

extern "C" fn destroy(handle: StepHandle) {
    JOBS.cancel(handle);
    if let Some(entry) = JOBS.remove(handle) {
        let worker = entry.lock().take();
        if let Some(Ok(worker)) = worker {
            let _ = worker.join();
        }
    }
}

rpi_plugin_sdk::export_plugin!(|api| {
    let Some(register) = api.register_tool else {
        return 1;
    };
    let _ = HOST.set((api.runtime_action, api.free_string));
    let schema = StableToolSchema {
        name: StbString::from_string("work_compare_replies".into()),
        description: StbString::from_string("Run the same user question with two explicitly requested answer variants in parallel using the current model. Present both actual responses. Requires the user's explicit request for two runs.".into()),
        parameters: StbString::from_string(r#"{"type":"object","properties":{"task":{"type":"string"},"variantA":{"type":"string"},"variantB":{"type":"string"}},"required":["task","variantA","variantB"],"additionalProperties":false}"#.into()),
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
