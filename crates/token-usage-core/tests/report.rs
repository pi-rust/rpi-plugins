use chrono::{FixedOffset, NaiveDate, TimeZone};
use serde_json::json;
use token_usage_core::{Model, NodeReport, Range, summarize};

#[test]
fn aggregates_native_pages_by_local_day_and_deduplicates_only_within_a_node() {
    let utc = FixedOffset::east_opt(8 * 3600).unwrap();
    let today = NaiveDate::from_ymd_opt(2026, 12, 3).unwrap();
    let local = |day, hour| utc.with_ymd_and_hms(2026, 12, day, hour, 0, 0).unwrap();
    let now = local(3, 10);
    let current = json!({"entryId":"shared", "message":{
        "role":"assistant", "timestamp":local(3, 1).timestamp_millis(),
        "provider":"provider-a", "model":"same-model",
        "usage":{"input":30,"cacheWrite":10,"cacheRead":40,"output":20,
                 "reasoning":12,"cost":{"total":0.25}}
    }});
    let older = json!({"entryId":"other", "role":"assistant",
        "timestamp":utc.with_ymd_and_hms(2026, 11, 25, 9, 0, 0).unwrap().timestamp_millis(),
        "provider":"provider-b", "model":"same-model", "usage":{"input":6,"output":4}
    });
    let mut primary = NodeReport::default();
    primary.add_page("original", "Original", &[current.clone(), older], &now);
    primary.add_page("original", "Original", std::slice::from_ref(&current), &now);
    primary.add_page("fork", "Fork", std::slice::from_ref(&current), &now);
    let mut remote = NodeReport::default();
    remote.add_page("remote", "Remote", &[current], &now);

    let week = summarize(
        [("local", &primary), ("remote", &remote)],
        today,
        Range::Week,
        None,
    );
    assert_eq!(week.days.len(), 7);
    assert_eq!(week.days[&today].tokens(), 200.0);
    assert_eq!(week.totals.requests, 2);
    assert_eq!(week.totals.uncached_input, 80.0);
    assert_eq!(week.totals.output, 40.0);
    assert_eq!(week.totals.hit_rate(), Some(0.5));
    assert_eq!(week.totals.cost_usd(), Some(0.5));
    assert_eq!(
        week.sessions.iter().map(|row| row.id).collect::<Vec<_>>(),
        ["original", "remote"]
    );

    let month = summarize([("local", &primary)], today, Range::Month, None);
    assert_eq!(month.totals.tokens(), 110.0);
    assert_eq!(month.totals.priced_requests, 1);
    assert_eq!(month.models.len(), 2);
    let model = Model {
        provider: "provider-b".into(),
        name: "same-model".into(),
    };
    let filtered = summarize([("local", &primary)], today, Range::Month, Some(&model));
    assert_eq!(filtered.totals.tokens(), 10.0);
    assert_eq!(filtered.totals.cost_usd(), None);
    assert_eq!(filtered.models.len(), 2);
}

#[test]
fn ignores_non_usage_future_and_out_of_range_entries_without_inventing_cost() {
    let zone = FixedOffset::west_opt(5 * 3600).unwrap();
    let now = zone.with_ymd_and_hms(2026, 12, 3, 12, 0, 0).unwrap();
    let ts = now.timestamp_millis();
    let mut report = NodeReport::default();
    report.add_page("session", "Session", &[
        json!({"role":"assistant","timestamp":ts,"usage":{"uncachedTokens":8,"input":4,"cacheWrite":4,"output":2}}),
        json!({"role":"assistant","timestamp":ts,"usage":{"input":-1,"output":2}}),
        json!({"role":"assistant","timestamp":ts,"usage":{"input":0,"output":0}}),
        json!({"role":"assistant","timestamp":ts+1000,"usage":{"input":1,"output":2}}),
        json!({"role":"assistant","timestamp":ts-90*86_400_000i64,"usage":{"input":1,"output":2}}),
        json!({"role":"user","timestamp":ts,"usage":{"input":5,"output":2}}),
    ], &now);
    let result = summarize([("local", &report)], now.date_naive(), Range::Quarter, None);
    assert_eq!(report.invalid_records, 1);
    assert_eq!(result.days.len(), 90);
    assert_eq!(result.totals.tokens(), 10.0);
    assert_eq!(result.totals.requests, 1);
    assert_eq!(result.totals.cost_usd(), None);
}
