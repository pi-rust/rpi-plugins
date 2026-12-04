use crate::{
    Result,
    config::{Config, Job, Schedule, Timing},
    runner::{self, Run, Status},
};
use chrono::{DateTime, Utc};
use serde::{Deserialize, Serialize};
use std::{
    ffi::OsString,
    fs::{self, File, OpenOptions},
    io::{ErrorKind, Read, Write},
    path::{Path, PathBuf},
    time::Duration,
};
use tokio::{sync::watch, task::JoinSet, time};

const CONCURRENCY: usize = 4;
const MAX_STATE_BYTES: u64 = 512 * 1024;

pub(crate) enum Mode {
    Serve,
    List,
    Run(String),
}

#[derive(Deserialize, Serialize)]
#[serde(rename_all = "camelCase", deny_unknown_fields)]
struct State {
    schedule: Schedule,
    next_at: Option<DateTime<Utc>>,
    last_run: Option<Run>,
}

struct Entry {
    job: Job,
    timing: Timing,
    state: State,
    path: PathBuf,
}

impl Entry {
    fn load(job: Job, timing: Timing, directory: &Path, now: DateTime<Utc>) -> Result<Self> {
        let path = directory.join(format!("job-{}.json", job.id.to_ascii_lowercase()));
        let mut state = match File::open(&path) {
            Ok(file) => {
                let mut bytes = Vec::new();
                file.take(MAX_STATE_BYTES + 1).read_to_end(&mut bytes)?;
                if bytes.len() as u64 > MAX_STATE_BYTES {
                    return Err(format!("cron state exceeds size limit: {}", path.display()).into());
                }
                serde_json::from_slice(&bytes)
                    .map_err(|error| format!("invalid cron state {}: {error}", path.display()))?
            }
            Err(error) if error.kind() == ErrorKind::NotFound => State {
                schedule: job.schedule.clone(),
                next_at: timing.next(now, None)?,
                last_run: None,
            },
            Err(error) => return Err(error.into()),
        };
        if state.schedule != job.schedule {
            state.schedule = job.schedule.clone();
            state.next_at = timing.next(now, None)?;
        }
        Ok(Self {
            job,
            timing,
            state,
            path,
        })
    }

    fn save(&self) -> Result<()> {
        let mut file = tempfile::NamedTempFile::new_in(
            self.path.parent().ok_or("missing cron state directory")?,
        )?;
        serde_json::to_writer(file.as_file_mut(), &self.state)?;
        file.as_file_mut().write_all(b"\n")?;
        file.as_file().sync_all()?;
        file.persist(&self.path)?;
        #[cfg(unix)]
        File::open(self.path.parent().ok_or("missing cron state directory")?)?.sync_all()?;
        Ok(())
    }

    fn recover(&mut self) {
        if let Some(run) = self
            .state
            .last_run
            .as_mut()
            .filter(|run| run.status == Status::Running)
        {
            run.finish(Status::Interrupted);
        }
    }

    fn advance(&mut self, now: DateTime<Utc>) -> Result<()> {
        self.state.next_at = self.timing.next(now, self.state.next_at)?;
        Ok(())
    }

    fn start(&mut self, scheduled_at: Option<DateTime<Utc>>) -> Result<Run> {
        if scheduled_at.is_some() {
            self.advance(Utc::now())?;
        }
        let run = Run::start(scheduled_at);
        self.state.last_run = Some(run.clone());
        self.save()?;
        Ok(run)
    }

    fn settle(&mut self, run: Run) -> Result<()> {
        if run.scheduled_at.is_some() && self.due(Utc::now()) {
            self.advance(Utc::now())?;
        }
        eprintln!("[rpi-cron] {}: {:?}", self.job.id, run.status);
        self.state.last_run = Some(run);
        self.save()
    }

    fn due(&self, now: DateTime<Utc>) -> bool {
        self.job.enabled && self.state.next_at.is_some_and(|next| next <= now)
    }
}

pub(crate) async fn run(path: PathBuf, mode: Mode, stop: watch::Sender<bool>) -> Result<i32> {
    let config = Config::load(&path).map_err(|error| format!("{}: {error}", path.display()))?;
    let mut directory: OsString = config.path.into();
    directory.push(".state");
    let directory = PathBuf::from(directory);
    // The lock file is never replaced or deleted while a scheduler could be running.
    let _lock = if matches!(mode, Mode::List) {
        None
    } else {
        Some(lock(&directory)?)
    };
    let now = Utc::now();
    let mut entries = config
        .jobs
        .into_iter()
        .map(|(job, timing)| Entry::load(job, timing, &directory, now))
        .collect::<Result<Vec<_>>>()?;
    if matches!(mode, Mode::List) {
        let rows: Vec<_> = entries
            .iter()
            .map(|entry| {
                serde_json::json!({
                    "id": entry.job.id,
                    "enabled": entry.job.enabled,
                    "nextAt": entry.job.enabled.then_some(entry.state.next_at).flatten(),
                    "schedule": entry.state.schedule,
                    "lastRun": entry.state.last_run,
                })
            })
            .collect();
        serde_json::to_writer_pretty(std::io::stdout().lock(), &rows)?;
        writeln!(std::io::stdout().lock())?;
        return Ok(0);
    }
    let rpi = std::env::current_exe()?;
    if let Mode::Run(id) = mode {
        let entry = entries
            .iter_mut()
            .find(|entry| entry.job.id.eq_ignore_ascii_case(&id))
            .ok_or_else(|| format!("unknown cron job {id:?}"))?;
        let record = entry.start(None)?;
        let run = runner::run(&entry.job, &rpi, record, stop.subscribe()).await;
        let code = i32::from(run.status != Status::Succeeded);
        entry.settle(run)?;
        return Ok(code);
    }

    for entry in &mut entries {
        entry.recover();
        if !entry.job.catch_up
            && entry.job.enabled
            && entry.state.next_at.is_some_and(|next| next < now)
        {
            entry.advance(now)?;
        }
        entry.save()?;
    }
    eprintln!("[rpi-cron] started with {} job(s)", entries.len());
    let mut tasks = JoinSet::new();
    let outcome = serve(&mut entries, rpi, &mut tasks, stop.subscribe()).await;
    stop.send_replace(true);
    let mut cleanup = Ok(());
    while let Some(joined) = tasks.join_next().await {
        let result = joined
            .map_err(Into::into)
            .and_then(|(index, run)| entries[index].settle(run));
        cleanup = cleanup.and(result);
    }
    outcome.and(cleanup).map(|()| 0)
}

async fn serve(
    entries: &mut [Entry],
    rpi: PathBuf,
    tasks: &mut JoinSet<(usize, Run)>,
    mut stop: watch::Receiver<bool>,
) -> Result<()> {
    let mut tick = time::interval(Duration::from_millis(250));
    tick.set_missed_tick_behavior(time::MissedTickBehavior::Skip);
    loop {
        tokio::select! {
            biased;
            _ = async { let _ = stop.wait_for(|value| *value).await; } => return Ok(()),
            Some(joined) = tasks.join_next() => {
                let (index, run) = joined?;
                entries[index].settle(run)?;
            }
            _ = tick.tick() => {
                let now = Utc::now();
                // Pick the earliest due job, so frequent jobs cannot starve later entries.
                while tasks.len() < CONCURRENCY && !*stop.borrow() {
                    let Some((index, entry)) = entries.iter_mut().enumerate()
                        .filter(|(_, entry)| entry.due(now) && !entry.state.last_run.as_ref().is_some_and(|run| run.status == Status::Running))
                        .min_by_key(|(_, entry)| entry.state.next_at) else { break; };
                    let run = entry.start(entry.state.next_at)?;
                    let job = entry.job.clone();
                    let rpi = rpi.clone();
                    let stop = stop.clone();
                    tasks.spawn(async move { (index, runner::run(&job, &rpi, run, stop).await) });
                }
            }
        }
    }
}

fn lock(directory: &Path) -> Result<File> {
    fs::create_dir_all(directory)?;
    let file = OpenOptions::new()
        .create(true)
        .truncate(false)
        .write(true)
        .read(true)
        .open(directory.join("scheduler.lock"))?;
    if let Err(error) = fs2::FileExt::try_lock_exclusive(&file) {
        if error.raw_os_error() == fs2::lock_contended_error().raw_os_error() {
            return Err("another scheduler or manual run owns this config".into());
        }
        return Err(error.into());
    }
    Ok(file)
}

#[cfg(test)]
mod tests {
    use super::*;
    use crate::config::Action;

    #[test]
    fn scheduled_slot_is_saved_before_execution_and_not_replayed_after_restart() {
        let directory = tempfile::tempdir().unwrap();
        let now = Utc::now();
        let job = Job {
            id: "once".into(),
            schedule: Schedule::At { time: now },
            action: Action::Command {
                argv: vec!["unused".into()],
            },
            enabled: true,
            catch_up: true,
            timeout_seconds: 10,
            cwd: PathBuf::new(),
        };
        let mut entry = Entry::load(
            job.clone(),
            Timing::compile(&job.schedule).unwrap(),
            directory.path(),
            now,
        )
        .unwrap();
        assert!(entry.due(now));
        entry.start(Some(now)).unwrap();
        let mut restarted = Entry::load(
            job.clone(),
            Timing::compile(&job.schedule).unwrap(),
            directory.path(),
            now,
        )
        .unwrap();
        restarted.recover();
        assert!(!restarted.due(now));
        assert_eq!(
            restarted.state.last_run.unwrap().status,
            Status::Interrupted
        );
    }

    #[test]
    fn only_one_scheduler_can_own_a_config() {
        let directory = tempfile::tempdir().unwrap();
        let owner = lock(directory.path()).unwrap();
        assert!(
            lock(directory.path())
                .unwrap_err()
                .to_string()
                .contains("owns this config")
        );
        drop(owner);
        assert!(lock(directory.path()).is_ok());
    }
}
