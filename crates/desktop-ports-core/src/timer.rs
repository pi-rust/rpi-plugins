use serde::{Deserialize, Serialize};
use std::time::{SystemTime, UNIX_EPOCH};

use crate::{Context, Result, io, split, state};

#[derive(Deserialize, Serialize)]
struct Timer {
    phase: Phase,
    duration: u64,
    remaining: u64,
    deadline: Option<u64>,
    #[serde(default)]
    paused: bool,
    rounds: u64,
}

#[derive(Default, Deserialize, Serialize)]
enum Phase {
    #[default]
    Focus,
    Break,
}

impl Phase {
    fn label(&self) -> &'static str {
        match self {
            Self::Focus => "专注",
            Self::Break => "休息",
        }
    }
}

impl Default for Timer {
    fn default() -> Self {
        Self {
            phase: Phase::Focus,
            duration: 1500,
            remaining: 1500,
            deadline: None,
            paused: false,
            rounds: 0,
        }
    }
}

impl Timer {
    fn settle(&mut self, now: u64) -> bool {
        if self.deadline.is_none_or(|deadline| deadline > now) {
            return false;
        }
        self.deadline = None;
        self.paused = false;
        match self.phase {
            Phase::Focus => {
                self.rounds = self.rounds.saturating_add(1);
                self.phase = Phase::Break;
                self.duration = 300;
            }
            Phase::Break => {
                self.phase = Phase::Focus;
                self.duration = 1500;
            }
        }
        self.remaining = self.duration;
        true
    }

    fn display(&self, now: u64) -> String {
        let remaining = self
            .deadline
            .map_or(self.remaining, |end| end.saturating_sub(now));
        let state = match self.deadline {
            Some(_) => "计时中",
            None if self.paused => "已暂停",
            None => "待开始",
        };
        format!(
            "{} · {} {:02}:{:02} · 已完成 {} 轮专注",
            self.phase.label(),
            state,
            remaining / 60,
            remaining % 60,
            self.rounds
        )
    }
}

pub fn run(context: &Context, args: &str) -> Result<String> {
    let now = SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map_err(io)?
        .as_secs();
    let (action, rest) = split(args);
    state::transact(context, "pomodoro", |timer: &mut Timer| {
        let mut changed = timer.settle(now);
        match action {
            "" | "status" if rest.is_empty() => {}
            "start" if timer.deadline.is_none() => {
                if !rest.is_empty() {
                    let minutes = rest
                        .parse::<u64>()
                        .ok()
                        .filter(|n| (1..=180).contains(n))
                        .ok_or("时长需为 1–180 分钟整数。")?;
                    timer.duration = minutes * 60;
                    timer.remaining = timer.duration;
                }
                timer.deadline = Some(now + timer.remaining);
                timer.paused = false;
                changed = true;
            }
            "start" => return Err("已有计时，暂停或重置后可重新设置时长。".into()),
            "pause" if rest.is_empty() => {
                if let Some(end) = timer.deadline.take() {
                    timer.remaining = end.saturating_sub(now);
                    timer.paused = true;
                    changed = true;
                }
            }
            "reset" if rest.is_empty() => {
                timer.deadline = None;
                timer.remaining = timer.duration;
                timer.paused = false;
                changed = true;
            }
            _ => return Err("用法 /work-focus status、start [分钟]、pause 或 reset。".into()),
        }
        Ok((timer.display(now), changed))
    })
}
