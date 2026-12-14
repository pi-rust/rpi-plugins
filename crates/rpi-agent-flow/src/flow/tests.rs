use super::*;
use std::cell::{Cell, RefCell};

fn params() -> Value {
    json!({"action":"run","goal":"check","parallel":2,"mode":"read","tasks":[
        {"role":"a","task":"A","deps":[]},
        {"role":"b","task":"B","deps":[]},
        {"role":"c","task":"C","deps":[1]},
        {"role":"d","task":"D","deps":[2,3]}
    ]})
}

fn header(result: &str) -> Value {
    let line = result.lines().next().unwrap();
    assert!(line.len() < 4096);
    serde_json::from_str(line.strip_prefix("FLOW/1 ").unwrap()).unwrap()
}

#[test]
fn validates_before_start_and_never_launches_a_preview() {
    for deps in [json!([0]), json!([1, 1]), json!([3]), json!([4])] {
        let mut p = params();
        p["tasks"][2]["deps"] = deps;
        assert!(parse(p).is_err());
    }
    for (field, v) in [
        ("goal", json!(" ")),
        ("goal", json!("中".repeat(900))),
        ("mode", json!("root")),
        ("parallel", json!(7)),
        ("tasks", json!([])),
    ] {
        let mut p = params();
        p[field] = v;
        assert!(parse(p).is_err());
    }
    let mut p = params();
    p["action"] = json!("plan");
    let result = run(
        parse(p.clone()).unwrap(),
        &|_| panic!(),
        &AtomicBool::new(false),
        |_| panic!(),
    )
    .unwrap();
    assert_eq!(header(&result), json!({"plan":p,"rows":[]}));
}

#[test]
fn fills_free_slots_without_waiting_for_the_whole_batch() {
    let active = RefCell::new(Vec::new());
    let launches = Cell::new(0);
    let stalled = Cell::new(false);
    let host = |args: Value| {
        let mut active = active.borrow_mut();
        match args["op"].as_str().unwrap() {
            "start" => {
                assert_eq!(args["tools"], json!(["read"]));
                assert!(active.len() < 2);
                let id = launches.get() + 1;
                launches.set(id);
                if id == 3 {
                    assert_eq!(*active, vec![2]);
                    assert!(args["input"].as_str().unwrap().contains("report-1"));
                }
                if id == 4 {
                    assert!(active.is_empty());
                }
                active.push(id);
                Ok(json!({"runId":id.to_string()}))
            }
            "poll" if args["runId"] == "2" && !stalled.replace(true) => {
                Ok(json!({"status":"running","turns":1}))
            }
            "poll" => Ok(
                json!({"status":"done","result":{"status":"completed","text":format!("report-{}",args["runId"].as_str().unwrap())}}),
            ),
            "dispose" => {
                let id: i32 = args["runId"].as_str().unwrap().parse().unwrap();
                active.retain(|i| *i != id);
                Ok(json!({}))
            }
            _ => panic!(),
        }
    };
    let mut updates = Vec::new();
    let result = run(
        parse(params()).unwrap(),
        &host,
        &AtomicBool::new(false),
        |u| updates.push(u),
    )
    .unwrap();
    assert!(active.borrow().is_empty());
    assert!(updates[0].matches("执行中").count() == 2);
    assert!(
        header(&result)["rows"]
            .as_array()
            .unwrap()
            .iter()
            .all(|r| r["state"] == "done")
    );
}

#[test]
fn failures_block_descendants_but_not_independent_work() {
    for failure in [
        Err("poll failed".into()),
        Ok(json!({"status":"failed"})),
        Ok(
            json!({"status":"done","result":{"status":"completed","turnLimited":true,"text":"partial"}}),
        ),
        Ok(json!({"status":"done","result":{"status":"completed","text":"BLOCKED: missing file"}})),
    ] {
        let calls = Cell::new(0);
        let disposed = Cell::new(0);
        let host = |args: Value| match args["op"].as_str().unwrap() {
            "start" => {
                calls.set(calls.get() + 1);
                Ok(json!({"runId":calls.get().to_string()}))
            }
            "poll" if args["runId"] == "1" => failure.clone(),
            "poll" => Ok(json!({"status":"done","result":{"status":"completed","text":"B"}})),
            "dispose" => {
                disposed.set(disposed.get() + 1);
                Ok(json!({}))
            }
            _ => panic!(),
        };
        let result = run(
            parse(params()).unwrap(),
            &host,
            &AtomicBool::new(false),
            |_| {},
        )
        .unwrap();
        assert_eq!((calls.get(), disposed.get()), (2, 2));
        let data = header(&result);
        let states: Vec<_> = data["rows"]
            .as_array()
            .unwrap()
            .iter()
            .map(|r| r["state"].as_str().unwrap())
            .collect();
        assert_eq!(states, ["failed", "done", "blocked", "blocked"]);
    }
}

#[test]
fn cancellation_disposes_every_running_child_and_skips_queued_tasks() {
    let stop = AtomicBool::new(false);
    let calls = Cell::new(0);
    let disposed = Cell::new(0);
    let host = |args: Value| match args["op"].as_str().unwrap() {
        "start" => {
            calls.set(calls.get() + 1);
            Ok(json!({"runId":calls.get().to_string()}))
        }
        "dispose" => {
            disposed.set(disposed.get() + 1);
            Ok(json!({}))
        }
        _ => panic!(),
    };
    assert!(
        run(parse(params()).unwrap(), &host, &stop, |_| stop
            .store(true, Ordering::Release))
        .is_err()
    );
    assert_eq!((calls.get(), disposed.get()), (2, 2));
}

#[test]
fn trace_header_survives_long_multibyte_and_escaped_reports() {
    let mut p = params();
    p["tasks"] = json!(vec![
        json!({"role":"校对","task":"文".repeat(74),"deps":[]});
        8
    ]);
    let plan = parse(p).unwrap();
    let mut rows: Vec<_> = (0..8)
        .map(|_| Row {
            state: State::Done,
            report: "\u{1}".repeat(200),
            ..Default::default()
        })
        .collect();
    assert_eq!(
        header(&output(&plan, &mut rows))["rows"]
            .as_array()
            .unwrap()
            .len(),
        8
    );
    assert_eq!(clip("小组", 4), "小…");
}
