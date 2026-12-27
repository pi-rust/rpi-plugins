//! Local, registration-scoped observer. Only numeric summaries leave the callback.
#![forbid(unsafe_code)]

mod composition;
mod snapshot;
use composition::{Composition, Prompt};
use rpi_plugin_sdk::{EventTag as Tag, StepHandle, handles::ToolHandles};
use serde_json::{Value, json};
use std::time::{Instant, SystemTime, UNIX_EPOCH};

static OBSERVERS: ToolHandles<Observer> = ToolHandles::new();
const MAX_EVENT_BYTES: usize = 16 * 1024 * 1024;

// This is a visible-text estimate, not a model tokenizer. Count non-ASCII
// characters separately so that Chinese and English labels remain comparable.
fn estimate(text: &str) -> u64 {
    composition::units(text).div_ceil(4)
}

struct Request {
    start: Instant,
    first: Option<Instant>,
    parts: Composition,
    provider: Option<String>,
    model: Option<String>,
}

#[derive(Default)]
struct Observer {
    session: Option<String>,
    system: Prompt,
    pending: Option<Request>,
}

fn identifier(v: &Value) -> Option<String> {
    v.as_str()
        .filter(|s| !s.is_empty() && s.len() <= 256 && !s.chars().any(char::is_control))
        .map(str::to_owned)
}

impl Observer {
    fn observe(&mut self, tag: Tag, event: &Value, now: Instant) -> Option<Value> {
        match tag {
            Tag::SessionStart | Tag::SessionBeforeSwitch | Tag::SessionShutdown => {
                *self = Self::default()
            }
            Tag::BeforeAgentStart => {
                self.session = identifier(&event["sessionId"]);
                self.system = event["systemPrompt"]
                    .as_str()
                    .map(Prompt::parse)
                    .unwrap_or_default();
                self.pending = None;
            }
            Tag::BeforeProviderRequest => {
                self.pending = None;
                if let Some(id) = event.get("sessionId") {
                    let id = identifier(id);
                    if self.session != id {
                        self.system = Prompt::default();
                    }
                    self.session = id;
                }
                self.session.as_ref()?;
                self.pending = Some(Request {
                    start: now,
                    first: None,
                    parts: Composition::collect(
                        self.system,
                        event["messages"].as_array()?,
                        &event["tools"],
                    ),
                    provider: identifier(&event["provider"]),
                    model: identifier(&event["model"]),
                });
            }
            Tag::MessageUpdate => {
                let delta = event.get("assistantMessageEvent").unwrap_or(event);
                if matches!(
                    delta["type"].as_str(),
                    Some("text_delta" | "thinking_delta" | "toolcall_delta")
                ) && delta["delta"].as_str().is_some_and(|s| !s.is_empty())
                {
                    self.pending.as_mut()?.first.get_or_insert(now);
                }
            }
            Tag::MessageEnd | Tag::AfterProviderResponse => {
                if event["role"] != "assistant"
                    || event
                        .get("sessionId")
                        .is_some_and(|id| identifier(id) != self.session)
                {
                    return None;
                }
                // Either terminal notification may arrive first. Consume a request only once.
                let request = self.pending.take()?;
                let elapsed = now.saturating_duration_since(request.start).as_secs_f64();
                let ttft = request.first.map(|first| {
                    first.saturating_duration_since(request.start).as_secs_f64() * 1000.0
                });
                let usage = &event["usage"];
                let input = usage["input"]
                    .as_u64()
                    .and_then(|n| n.checked_add(usage["cacheRead"].as_u64()?))
                    .and_then(|n| n.checked_add(usage["cacheWrite"].as_u64()?));
                let output = usage["output"].as_u64();
                let tps = output.filter(|_| elapsed > 0.0).map(|n| n as f64 / elapsed);
                let p = request.parts;
                return Some(json!({
                    "schemaVersion": 1, "observedAt": SystemTime::now().duration_since(UNIX_EPOCH).ok()?.as_millis(),
                    "provider": request.provider, "model": request.model,
                    "failed": matches!(event["stopReason"].as_str(), Some("error" | "aborted")),
                    "latencyMs": elapsed * 1000.0, "ttftMs": ttft, "outputTps": tps,
                    "inputTokens": input, "outputTokens": output, "cacheRead": usage["cacheRead"].as_u64(),
                    "turns": p.turns, "toolResults": p.tool_results, "skippedBlocks": p.skipped,
                    "estimatedTokens": p.estimates()
                }));
            }
            Tag::AgentSettled => self.pending = None,
            _ => (),
        }
        None
    }
}

rpi_plugin_sdk::event_handler! {
    fn dispatch(event, handle) {
        let now = Instant::now();
        let Some(registration) = OBSERVERS.get(handle) else { return 0; };
        let mut observer = registration.lock();
        if registration.cancelled.load(std::sync::atomic::Ordering::Acquire) { return 0; }
        let tag = event.tag();
        if tag == Tag::MessageUpdate && observer.pending.as_ref().is_none_or(|r| r.first.is_some()) { return 0; }
        let raw = match tag {
            Tag::MessageUpdate | Tag::MessageEnd => event.message_text(),
            Tag::BeforeAgentStart | Tag::BeforeProviderRequest | Tag::AfterProviderResponse => event.data_text(),
            _ => None,
        };
        let value = match raw {
            Some(raw) => match (raw.len() <= MAX_EVENT_BYTES).then(|| serde_json::from_str(&raw).ok()).flatten() {
                Some(value) => value,
                None => {
                    if tag == Tag::BeforeAgentStart { *observer = Observer::default(); }
                    if tag != Tag::MessageUpdate { observer.pending = None; }
                    return 0;
                }
            },
            None => Value::Null,
        };
        if let Some(summary) = observer.observe(tag, &value, now)
            && let Some(session) = observer.session.as_deref() {
            let _ = snapshot::publish(session, &summary);
        }
        0
    }
}

extern "C" fn stop(handle: StepHandle) {
    OBSERVERS.cancel(handle);
}
extern "C" fn finish(handle: StepHandle) -> i32 {
    OBSERVERS.remove(handle);
    0
}

rpi_plugin_sdk::export_shared_plugin!(|api| {
    let (Some(lifecycle), Some(subscribe)) =
        (api.register_plugin_lifecycle, api.register_event_handler)
    else {
        return 1;
    };
    let handle = OBSERVERS.insert(Observer::default());
    let code = lifecycle(stop, finish, handle);
    if code != 0 {
        finish(handle);
        return code;
    }
    for tag in [
        Tag::SessionStart,
        Tag::SessionBeforeSwitch,
        Tag::SessionShutdown,
        Tag::BeforeAgentStart,
        Tag::BeforeProviderRequest,
        Tag::MessageUpdate,
        Tag::AfterProviderResponse,
        Tag::MessageEnd,
        Tag::AgentSettled,
    ] {
        let code = subscribe(tag, dispatch, handle);
        if code != 0 {
            stop(handle);
            return code;
        }
    }
    0
});

#[cfg(test)]
mod tests {
    use super::*;
    use std::time::Duration;

    #[test]
    fn only_summary_survives_and_terminals_do_not_double_count() {
        let t = Instant::now();
        let mut c = Observer::default();
        c.observe(
            Tag::BeforeAgentStart,
            &json!({"sessionId":"one","systemPrompt":"test"}),
            t,
        );
        let request = json!({"provider":"test","model":"atlas","headers":{"foo":"private"},"messages":[
            {"role":"user","content":"你好"},
            {"role":"assistant","content":[{"type":"text","text":"test"},{"type":"toolCall","name":"read","arguments":{"path":"private"}}]},
            {"role":"toolResult","toolName":"read","content":[{"type":"text","text":"private"}]},
            {"role":"toolResult","toolName":"bash","content":[{"type":"text","text":"abc"},{"type":"image","data":"private"}]}
        ]});
        c.observe(Tag::BeforeProviderRequest, &request, t);
        for (ms, text) in [(5, ""), (100, "x"), (150, "y")] {
            c.observe(
                Tag::MessageUpdate,
                &json!({"assistantMessageEvent":{"type":"text_delta","delta":text}}),
                t + Duration::from_millis(ms),
            );
        }
        let response = json!({"role":"assistant","content":"private","usage":{"input":1,"cacheRead":2,"cacheWrite":3,"output":7}});
        let end = t + Duration::from_secs(1);
        let row = c
            .observe(Tag::AfterProviderResponse, &response, end)
            .unwrap();
        assert!(c.observe(Tag::MessageEnd, &response, end).is_none());
        assert!(!row.to_string().contains("private"));
        assert_eq!(row["inputTokens"], 6);
        assert_eq!(row["outputTps"], 7.0);
        assert_eq!(row["ttftMs"], 100.0);
        assert_eq!(row["skippedBlocks"], 1);
        let parts = &row["estimatedTokens"];
        for (key, count) in [
            ("system", 1),
            ("user", 2),
            ("assistant", 1),
            ("fileReads", 2),
            ("toolResults", 1),
        ] {
            assert_eq!(parts[key], count);
        }
        assert!(parts["toolCalls"].as_u64().unwrap() > 0);
    }

    #[test]
    fn sessions_are_isolated_and_missing_timing_is_not_zero() {
        let mut c = Observer::default();
        let now = Instant::now();
        c.observe(
            Tag::BeforeAgentStart,
            &json!({"sessionId":"a","systemPrompt":"test"}),
            now,
        );
        c.observe(
            Tag::BeforeProviderRequest,
            &json!({"sessionId":"b","messages":[]}),
            now,
        );
        let response = json!({"role":"assistant","sessionId":"b","stopReason":"error"});
        assert!(
            c.observe(
                Tag::MessageEnd,
                &json!({"role":"assistant","sessionId":"a"}),
                now
            )
            .is_none()
        );
        let row = c.observe(Tag::MessageEnd, &response, now).unwrap();
        assert!(row["estimatedTokens"]["system"].is_null());
        assert_eq!(row["failed"], true);
        for key in ["inputTokens", "outputTps", "ttftMs"] {
            assert!(row[key].is_null());
        }
        c.observe(Tag::BeforeProviderRequest, &json!({"messages":[]}), now);
        c.observe(Tag::SessionBeforeSwitch, &Value::Null, now);
        assert!(c.observe(Tag::MessageEnd, &response, now).is_none());
    }
}
