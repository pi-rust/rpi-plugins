use serde::{Deserialize, Serialize};

use crate::{Context, Result, short, split, state};

#[derive(Default, Deserialize, Serialize)]
struct Board {
    next_id: u64,
    cards: Vec<Card>,
}

#[derive(Deserialize, Serialize)]
struct Card {
    id: u64,
    title: String,
    column: Column,
}

#[derive(Clone, Copy, Deserialize, PartialEq, Serialize)]
#[serde(rename_all = "snake_case")]
enum Column {
    Todo,
    InProgress,
    InReview,
    Done,
}

impl Column {
    fn label(self) -> &'static str {
        match self {
            Self::Todo => "待办",
            Self::InProgress => "进行中",
            Self::InReview => "待验收",
            Self::Done => "已完成",
        }
    }

    fn parse(value: &str) -> Result<Self> {
        match value {
            "todo" => Ok(Self::Todo),
            "doing" => Ok(Self::InProgress),
            "review" => Ok(Self::InReview),
            "done" => Ok(Self::Done),
            _ => Err("状态需为 todo、doing、review 或 done。".into()),
        }
    }
}

pub fn run(context: &Context, args: &str) -> Result<String> {
    let (action, rest) = split(args);
    state::transact(context, "taskboard", |board: &mut Board| {
        match action {
            "" | "list" if rest.is_empty() => {
                let columns = [Column::Todo, Column::InProgress, Column::InReview, Column::Done];
                let active = board.cards.iter().filter(|card| card.column != Column::Done);
                let counts = columns.iter().map(|column| {
                    format!("{} {}", column.label(), board.cards.iter().filter(|card| card.column == *column).count())
                }).collect::<Vec<_>>();
                let rows = active.take(6).map(|card| {
                    format!("#{} [{}] {}", card.id, card.column.label(), short(&card.title, 35))
                }).collect::<Vec<_>>();
                Ok((counts.join(" · ") + "\n" + &rows.join("\n"), false))
            }
            "add" => {
                if rest.is_empty() || rest.len() > 600 || rest.chars().any(char::is_control) {
                    return Err("请输入 1–600 字节的单行任务名称。".into());
                }
                if board.cards.len() >= 1000 {
                    return Err("看板达到 1000 张卡片上限。".into());
                }
                let id = board.next_id.checked_add(1).ok_or("任务编号已用尽。")?;
                board.next_id = id;
                board.cards.push(Card { id, title: rest.into(), column: Column::Todo });
                Ok((format!("已添加待办 #{id} {}", short(rest, 50)), true))
            }
            "move" | "show" => {
                let (number, column) = split(rest);
                let id = number.trim_start_matches('#').parse::<u64>().map_err(|_| "请填写任务编号。")?;
                let card = board.cards.iter_mut().find(|card| card.id == id).ok_or("找不到该任务。")?;
                if action == "show" {
                    if !column.is_empty() {
                        return Err("查看卡片只需填写任务编号。".into());
                    }
                    return Ok((format!("#{} [{}] {}", card.id, card.column.label(), short(&card.title, 110)), false));
                }
                let column = Column::parse(column)?;
                let changed = card.column != column;
                card.column = column;
                Ok((format!("#{} [{}] {}", card.id, column.label(), short(&card.title, 50)), changed))
            }
            _ => Err("用法 /work-tasks list、add <标题>、move <编号> <todo|doing|review|done>、show <编号>。".into()),
        }
    })
}
