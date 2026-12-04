use crate::Result;
use chrono::{DateTime, FixedOffset, TimeDelta, Utc};
use croner::Cron;
use serde::{Deserialize, Serialize};
use std::{
    collections::HashSet,
    fs::File,
    io::Read,
    path::{Path, PathBuf},
};

const MAX_CONFIG_BYTES: u64 = 256 * 1024;
const MAX_JOBS: usize = 128;

#[derive(Deserialize)]
#[serde(deny_unknown_fields)]
struct ConfigFile {
    jobs: Vec<Job>,
}

#[derive(Clone, Deserialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
pub(crate) struct Job {
    pub id: String,
    pub schedule: Schedule,
    pub action: Action,
    #[serde(default = "enabled")]
    pub enabled: bool,
    #[serde(default = "enabled")]
    pub catch_up: bool,
    #[serde(default = "timeout_seconds")]
    pub timeout_seconds: u64,
    #[serde(default)]
    pub cwd: PathBuf,
}

#[derive(Clone, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum Schedule {
    At {
        time: DateTime<Utc>,
    },
    Every {
        seconds: u32,
    },
    Cron {
        expression: String,
        #[serde(default = "utc_offset")]
        offset: String,
    },
}

#[derive(Clone, Deserialize)]
#[serde(tag = "type", rename_all = "snake_case", deny_unknown_fields)]
pub(crate) enum Action {
    Prompt {
        text: String,
        #[serde(default)]
        tools: Vec<String>,
        model: Option<String>,
    },
    Command {
        argv: Vec<String>,
    },
}

pub(crate) enum Timing {
    At(DateTime<Utc>),
    Every(TimeDelta),
    Cron(Box<Cron>, FixedOffset),
}

impl Timing {
    pub fn compile(schedule: &Schedule) -> Result<Self> {
        Ok(match schedule {
            Schedule::At { time } => Self::At(*time),
            Schedule::Every { seconds } if *seconds > 0 => {
                Self::Every(TimeDelta::seconds(i64::from(*seconds)))
            }
            Schedule::Every { .. } => return Err("interval must be at least one second".into()),
            Schedule::Cron { expression, offset } => {
                if expression.split_whitespace().count() != 5 {
                    return Err("cron expression must have five fields".into());
                }
                Self::Cron(Box::new(Cron::new(expression).parse()?), offset.parse()?)
            }
        })
    }

    pub fn next(
        &self,
        now: DateTime<Utc>,
        consumed: Option<DateTime<Utc>>,
    ) -> Result<Option<DateTime<Utc>>> {
        let now = now.max(consumed.unwrap_or(now));
        match self {
            Self::At(time) => Ok(consumed.is_none().then_some(*time)),
            Self::Every(period) => {
                let base = consumed.unwrap_or(now);
                let elapsed = now.signed_duration_since(base).num_seconds().max(0);
                let seconds = period.num_seconds();
                let advance = TimeDelta::seconds(elapsed / seconds * seconds + seconds);
                Ok(Some(
                    base.checked_add_signed(advance)
                        .ok_or("interval exceeds the calendar range")?,
                ))
            }
            Self::Cron(cron, offset) => Ok(Some(
                cron.find_next_occurrence(&now.with_timezone(offset), false)?
                    .to_utc(),
            )),
        }
    }
}

pub(crate) struct Config {
    pub path: PathBuf,
    pub jobs: Vec<(Job, Timing)>,
}

impl Config {
    pub fn load(path: &Path) -> Result<Self> {
        let path = path.canonicalize()?;
        if !path.metadata()?.is_file() {
            return Err("cron configuration must be a regular file".into());
        }
        let mut bytes = Vec::new();
        File::open(&path)?
            .take(MAX_CONFIG_BYTES + 1)
            .read_to_end(&mut bytes)?;
        if bytes.len() as u64 > MAX_CONFIG_BYTES {
            return Err("cron configuration exceeds 256 KiB".into());
        }
        let config: ConfigFile = serde_json::from_slice(&bytes)?;
        if config.jobs.len() > MAX_JOBS {
            return Err("cron configuration exceeds 128 jobs".into());
        }
        let directory = path.parent().ok_or("config path must have a parent")?;
        let base = if directory.file_name().is_some_and(|name| name == ".rpi") {
            directory.parent().unwrap_or(directory)
        } else {
            directory
        };
        let mut ids = HashSet::new();
        let mut jobs = Vec::new();
        for mut job in config.jobs {
            if !valid_id(&job.id) || !ids.insert(job.id.to_ascii_lowercase()) {
                return Err(format!("invalid or duplicate job id {:?}", job.id).into());
            }
            let timing = job
                .validate()
                .map_err(|error| format!("job {}: {error}", job.id))?;
            job.cwd = base.join(&job.cwd);
            jobs.push((job, timing));
        }
        Ok(Self { path, jobs })
    }
}

impl Job {
    fn validate(&self) -> Result<Timing> {
        if !(1..=86_400).contains(&self.timeout_seconds) {
            return Err("timeoutSeconds must be between 1 and 86400".into());
        }
        match &self.action {
            Action::Prompt { text, tools, model } => {
                if text.trim().is_empty() || text.len() > 24_000 {
                    return Err("prompt must be nonblank and at most 24000 bytes".into());
                }
                if tools.iter().any(|tool| !valid_id(tool)) {
                    return Err("tools must be individual tool names".into());
                }
                if model.as_ref().is_some_and(|value| value.trim().is_empty()) {
                    return Err("model must be nonblank".into());
                }
            }
            Action::Command { argv } => {
                if argv.first().is_none_or(|program| program.trim().is_empty())
                    || argv.iter().any(|arg| arg.contains('\0'))
                {
                    return Err(
                        "argv must start with an executable and contain no NUL bytes".into(),
                    );
                }
            }
        }
        Timing::compile(&self.schedule)
    }
}

fn valid_id(id: &str) -> bool {
    (1..=64).contains(&id.len())
        && id.as_bytes()[0].is_ascii_alphanumeric()
        && id
            .bytes()
            .all(|byte| byte.is_ascii_alphanumeric() || matches!(byte, b'_' | b'-'))
}

fn enabled() -> bool {
    true
}
fn timeout_seconds() -> u64 {
    1800
}
fn utc_offset() -> String {
    "+00:00".into()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn cron_honors_fixed_offset_and_standard_weekdays() {
        let timing = Timing::compile(&Schedule::Cron {
            expression: "0 9 * * 1-5".into(),
            offset: "+08:00".into(),
        })
        .unwrap();
        let after = "2026-11-27T02:00:00Z".parse().unwrap(); // Friday after 09:00
        assert_eq!(
            timing.next(after, None).unwrap(),
            Some("2026-11-30T01:00:00Z".parse().unwrap())
        );
    }

    #[test]
    fn fixed_intervals_coalesce_without_drifting() {
        let timing = Timing::compile(&Schedule::Every { seconds: 30 }).unwrap();
        let due = "2026-11-27T02:00:00Z".parse().unwrap();
        let now = "2026-11-27T02:02:03Z".parse().unwrap();
        assert_eq!(
            timing.next(now, Some(due)).unwrap(),
            Some("2026-11-27T02:02:30Z".parse().unwrap())
        );
    }
}
