//! Aggregate recorded assistant usage without depending on a desktop host.

use std::{
    cmp::Reverse,
    collections::{BTreeMap, HashSet},
};

use chrono::{DateTime, Days, NaiveDate, TimeZone, Utc};
use serde_json::Value;

#[derive(Clone, Debug, Eq, Ord, PartialEq, PartialOrd)]
pub struct Model {
    pub provider: String,
    pub name: String,
}

#[derive(Clone, Copy, Debug, Default, PartialEq)]
pub struct Totals {
    pub uncached_input: f64,
    pub cache_read: f64,
    pub output: f64,
    pub requests: u64,
    pub priced_requests: u64,
    cost_usd: f64,
}

impl Totals {
    fn add(&mut self, other: Self) {
        self.uncached_input += other.uncached_input;
        self.cache_read += other.cache_read;
        self.output += other.output;
        self.requests += other.requests;
        self.priced_requests += other.priced_requests;
        self.cost_usd += other.cost_usd;
    }

    pub fn tokens(self) -> f64 {
        self.uncached_input + self.cache_read + self.output
    }

    pub fn hit_rate(self) -> Option<f64> {
        let input = self.uncached_input + self.cache_read;
        (input > 0.0).then(|| self.cache_read / input)
    }

    pub fn cost_usd(self) -> Option<f64> {
        (self.priced_requests > 0).then_some(self.cost_usd)
    }
}

fn number(object: &Value, keys: &[&str]) -> Option<f64> {
    keys.iter().find_map(|key| {
        object
            .get(key)?
            .as_f64()
            .filter(|n| n.is_finite() && *n >= 0.0)
    })
}

fn counter(object: &Value, keys: &[&str]) -> Option<f64> {
    if keys.iter().any(|key| object.get(key).is_some()) {
        number(object, keys)
    } else {
        Some(0.0)
    }
}

fn recorded_usage(usage: &Value) -> Option<Totals> {
    let cache_read = counter(
        usage,
        &[
            "cacheRead",
            "cacheReadTokens",
            "cache_read_tokens",
            "cache_read",
            "cachedTokens",
        ],
    )?;
    let uncached_input = number(usage, &["uncachedTokens", "uncached_tokens"]).or_else(|| {
        let input = number(usage, &["input", "inputTokens", "input_tokens"])?;
        let writes = counter(
            usage,
            &[
                "cacheWrite",
                "cacheWriteTokens",
                "cache_write_tokens",
                "cache_write",
            ],
        )?;
        Some(input + writes)
    })?;
    let output = number(usage, &["output", "outputTokens", "output_tokens"])?;
    let cost = number(usage, &["costTotal", "totalCost", "cost_total"])
        .or_else(|| number(&usage["cost"], &["total"]))
        .or_else(|| number(usage, &["cost"]));
    (uncached_input + cache_read + output)
        .is_finite()
        .then_some(Totals {
            uncached_input,
            cache_read,
            output,
            requests: 1,
            priced_requests: u64::from(cost.is_some()),
            cost_usd: cost.unwrap_or_default(),
        })
}

struct Day {
    last_message: DateTime<Utc>,
    totals: Totals,
}

#[derive(Default)]
struct Session {
    title: String,
    days: BTreeMap<(NaiveDate, Model), Day>,
}

#[derive(Default)]
pub struct NodeReport {
    seen: HashSet<String>,
    sessions: BTreeMap<String, Session>,
    pub invalid_records: usize,
}

impl NodeReport {
    /// Supply sessions in creation order (oldest first) to attribute shared fork
    /// entries to their original session. Pages may overlap. Use one report per node.
    pub fn add_page(
        &mut self,
        session_id: &str,
        title: &str,
        entries: &[Value],
        as_of: &DateTime<impl TimeZone>,
    ) {
        let today = as_of.date_naive();
        let first = today
            .checked_sub_days(Days::new(89))
            .unwrap_or(NaiveDate::MIN);
        let zone = as_of.timezone();
        for entry in entries {
            let message = entry.get("message").unwrap_or(entry);
            let usage = &message["usage"];
            if message["role"] != "assistant" || !usage.is_object() {
                continue;
            }
            let Some(timestamp) = message["timestamp"]
                .as_i64()
                .and_then(DateTime::from_timestamp_millis)
            else {
                self.invalid_records += 1;
                continue;
            };
            let day = timestamp.with_timezone(&zone).date_naive();
            if !(first..=today).contains(&day)
                || timestamp.timestamp_millis() > as_of.timestamp_millis()
            {
                continue;
            }
            let Some(totals) = recorded_usage(usage) else {
                self.invalid_records += 1;
                continue;
            };
            if totals.tokens() == 0.0 && totals.cost_usd == 0.0 {
                continue;
            }
            if let Some(id) = entry["entryId"].as_str().filter(|id| !id.is_empty())
                && !self.seen.insert(id.to_owned())
            {
                continue;
            }
            let model = Model {
                provider: message["provider"].as_str().unwrap_or_default().to_owned(),
                name: message["model"].as_str().unwrap_or_default().to_owned(),
            };
            let session = self.sessions.entry(session_id.to_owned()).or_default();
            if session.title != title {
                session.title = title.to_owned();
            }
            let row = session.days.entry((day, model)).or_insert(Day {
                last_message: timestamp,
                totals: Totals::default(),
            });
            row.last_message = row.last_message.max(timestamp);
            row.totals.add(totals);
        }
    }
}

#[derive(Clone, Copy)]
pub enum Range {
    Week,
    Month,
    Quarter,
}

impl Range {
    fn days(self) -> u64 {
        match self {
            Self::Week => 7,
            Self::Month => 30,
            Self::Quarter => 90,
        }
    }
}

pub struct SessionRow<'a> {
    pub node: &'a str,
    pub id: &'a str,
    pub title: &'a str,
    pub last_message: DateTime<Utc>,
    pub totals: Totals,
}

#[derive(Default)]
pub struct Summary<'a> {
    pub totals: Totals,
    pub days: BTreeMap<NaiveDate, Totals>,
    pub models: Vec<(&'a Model, Totals)>,
    pub sessions: Vec<SessionRow<'a>>,
}

/// Node filtering is applied by the caller through the supplied reports.
/// Model rankings retain all models for the selected nodes and dates.
pub fn summarize<'a>(
    reports: impl IntoIterator<Item = (&'a str, &'a NodeReport)>,
    today: NaiveDate,
    range: Range,
    model_filter: Option<&Model>,
) -> Summary<'a> {
    let days = (0..range.days())
        .filter_map(|offset| {
            Some((
                today.checked_sub_days(Days::new(offset))?,
                Totals::default(),
            ))
        })
        .collect();
    let mut summary = Summary {
        days,
        ..Summary::default()
    };
    let mut models = BTreeMap::<&Model, Totals>::new();
    for (node, report) in reports {
        for (id, session) in &report.sessions {
            let mut totals = Totals::default();
            let mut last_message = None;
            for ((day, model), usage) in &session.days {
                let Some(daily) = summary.days.get_mut(day) else {
                    continue;
                };
                models.entry(model).or_default().add(usage.totals);
                if model_filter.is_some_and(|selected| selected != model) {
                    continue;
                }
                daily.add(usage.totals);
                totals.add(usage.totals);
                last_message = last_message.max(Some(usage.last_message));
            }
            if let Some(last_message) = last_message {
                summary.totals.add(totals);
                summary.sessions.push(SessionRow {
                    node,
                    id,
                    title: &session.title,
                    last_message,
                    totals,
                });
            }
        }
    }
    summary.models = models.into_iter().collect();
    summary.models.sort_by(|a, b| {
        b.1.tokens()
            .total_cmp(&a.1.tokens())
            .then_with(|| a.0.cmp(b.0))
    });
    summary
        .sessions
        .sort_by_key(|row| Reverse(row.last_message));
    summary
}
