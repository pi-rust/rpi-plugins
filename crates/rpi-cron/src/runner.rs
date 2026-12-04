use crate::{
    Result,
    config::{Action, Job},
};
use chrono::{DateTime, Utc};
use rpi_plugin_sdk::process::ProcessTree;
use serde::{Deserialize, Serialize};
use std::{
    io::{Seek, Write},
    path::Path,
    process::{Child, Command, Stdio},
    time::Duration,
};
use tokio::{
    io::{AsyncRead, AsyncReadExt},
    sync::watch,
    time::{self, Instant},
};

const OUTPUT_LIMIT: usize = 32 * 1024;

#[derive(Clone, Copy, Debug, Deserialize, Eq, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
pub(crate) enum Status {
    Running,
    Succeeded,
    Failed,
    TimedOut,
    Cancelled,
    Interrupted,
}

#[derive(Clone, Debug, Deserialize, Serialize)]
#[serde(rename_all = "camelCase")]
pub(crate) struct Run {
    pub status: Status,
    pub scheduled_at: Option<DateTime<Utc>>,
    pub started_at: DateTime<Utc>,
    pub finished_at: Option<DateTime<Utc>>,
    pub exit_code: Option<i32>,
    pub error: Option<String>,
    pub stdout: String,
    pub stderr: String,
    pub output_truncated: bool,
}

impl Run {
    pub fn start(scheduled_at: Option<DateTime<Utc>>) -> Self {
        Self {
            status: Status::Running,
            scheduled_at,
            started_at: Utc::now(),
            finished_at: None,
            exit_code: None,
            error: None,
            stdout: String::new(),
            stderr: String::new(),
            output_truncated: false,
        }
    }

    pub fn finish(&mut self, status: Status) {
        self.status = status;
        self.finished_at = Some(Utc::now());
    }
}

pub(crate) async fn run(
    job: &Job,
    rpi: &Path,
    mut record: Run,
    stop: watch::Receiver<bool>,
) -> Run {
    if *stop.borrow() {
        record.finish(Status::Cancelled);
    } else if let Err(error) = execute(job, rpi, &mut record, stop).await {
        record.error = Some(error.to_string());
        record.finish(Status::Failed);
    }
    record
}

fn command(job: &Job, rpi: &Path) -> Result<Command> {
    let mut command = match &job.action {
        Action::Prompt { text, tools, model } => {
            let mut input = tempfile::tempfile()?;
            input.write_all(text.as_bytes())?;
            input.rewind()?;
            let mut command = Command::new(rpi);
            command
                .args([
                    "--print",
                    "--no-session",
                    "--no-approve",
                    "--no-extensions",
                    "--no-skills",
                    "--no-prompt-templates",
                    "--no-context-files",
                ])
                .env_remove("RPI_SKIP_STDIN")
                .env_remove("RPI_FORCE_TUI")
                .stdin(Stdio::from(input));
            if tools.is_empty() {
                command.arg("--no-tools");
            } else {
                command.arg(format!("--tools={}", tools.join(",")));
            }
            if let Some(model) = model {
                command.arg(format!("--model={model}"));
            }
            command
        }
        Action::Command { argv } => {
            let program = Path::new(&argv[0]);
            let mut command = if program.components().count() > 1 || program.is_absolute() {
                Command::new(job.cwd.join(program))
            } else {
                Command::new(program)
            };
            command.args(&argv[1..]).stdin(Stdio::null());
            command
        }
    };
    command
        .current_dir(&job.cwd)
        .stdout(Stdio::piped())
        .stderr(Stdio::piped());
    ProcessTree::prepare(&mut command);
    Ok(command)
}

struct OwnedChild {
    child: Child,
    tree: Option<ProcessTree>,
}

impl OwnedChild {
    fn spawn(job: &Job, rpi: &Path) -> Result<Self> {
        let mut owned = Self {
            child: command(job, rpi)?.spawn()?,
            tree: None,
        };
        owned.tree = Some(ProcessTree::attach(&owned.child)?);
        Ok(owned)
    }

    fn kill(&mut self) {
        if let Some(tree) = self.tree.take() {
            tree.kill();
        }
        let _ = self.child.kill();
    }
}

impl Drop for OwnedChild {
    fn drop(&mut self) {
        self.kill();
        let _ = self.child.wait();
    }
}

async fn execute(
    job: &Job,
    rpi: &Path,
    record: &mut Run,
    mut stop: watch::Receiver<bool>,
) -> Result<()> {
    let mut child = OwnedChild::spawn(job, rpi)?;
    let stdout = tokio::process::ChildStdout::from_std(
        child.child.stdout.take().ok_or("missing stdout pipe")?,
    )?;
    let stderr = tokio::process::ChildStderr::from_std(
        child.child.stderr.take().ok_or("missing stderr pipe")?,
    )?;
    let mut output = Output::default();
    let mut errors = Output::default();
    let deadline = Instant::now() + Duration::from_secs(job.timeout_seconds);
    let (status, read_error) = {
        let drain = async { tokio::join!(output.read(stdout), errors.read(stderr)) };
        let wait = wait_for_exit(&mut child, deadline, &mut stop, &mut record.exit_code);
        tokio::pin!(drain, wait);
        tokio::select! {
            result = &mut drain => (wait.await?, Some(result)),
            status = &mut wait => (status?, time::timeout(Duration::from_secs(1), drain).await.ok()),
        }
    };
    record.stdout = String::from_utf8_lossy(&output.bytes).into_owned();
    record.stderr = String::from_utf8_lossy(&errors.bytes).into_owned();
    record.output_truncated = output.truncated || errors.truncated || read_error.is_none();
    record.finish(status);
    if let Some((stdout, stderr)) = read_error {
        record.error = stdout.and(stderr).err().map(|error| error.to_string());
    }
    Ok(())
}

async fn wait_for_exit(
    child: &mut OwnedChild,
    deadline: Instant,
    stop: &mut watch::Receiver<bool>,
    exit_code: &mut Option<i32>,
) -> std::io::Result<Status> {
    let mut poll = time::interval(Duration::from_millis(50));
    let status = loop {
        tokio::select! {
            biased;
            _ = stop.wait_for(|stopped| *stopped) => break Status::Cancelled,
            _ = time::sleep_until(deadline) => break Status::TimedOut,
            _ = poll.tick() => {
                if let Some(exit) = child.child.try_wait()? {
                    *exit_code = exit.code();
                    break if exit.success() { Status::Succeeded } else { Status::Failed };
                }
            }
        }
    };
    child.kill();
    Ok(status)
}

#[derive(Default)]
struct Output {
    bytes: Vec<u8>,
    truncated: bool,
}

impl Output {
    async fn read(&mut self, mut reader: impl AsyncRead + Unpin) -> std::io::Result<()> {
        let mut buffer = [0; 8192];
        loop {
            let read = reader.read(&mut buffer).await?;
            if read == 0 {
                return Ok(());
            }
            let keep = read.min(OUTPUT_LIMIT - self.bytes.len());
            self.bytes.extend_from_slice(&buffer[..keep]);
            self.truncated |= keep < read;
        }
    }
}
