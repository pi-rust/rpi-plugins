use std::{
    fs::{self, File, OpenOptions},
    io::{Read, Write},
    path::{Component, Path, PathBuf},
};

use fs2::FileExt;
use serde::{Serialize, de::DeserializeOwned};

use crate::{Context, Result, io};

const MAX_STATE_BYTES: u64 = 1024 * 1024;

pub fn bounded(path: &Path, max: u64) -> Result<String> {
    let metadata = path.symlink_metadata().map_err(io)?;
    if !metadata.is_file() || metadata.len() > max {
        return Err("只读取限额以内的普通文件。".into());
    }
    let mut text = String::new();
    File::open(path)
        .map_err(io)?
        .take(max + 1)
        .read_to_string(&mut text)
        .map_err(io)?;
    if text.len() as u64 > max {
        return Err("文件超过读取限额。".into());
    }
    Ok(text)
}

pub fn directory(context: &Context) -> Result<PathBuf> {
    let mut path = context.root.clone();
    for component in [".rpi", "desktop-plugins"] {
        path.push(component);
        match fs::create_dir(&path) {
            Ok(()) => {}
            Err(error) if error.kind() == std::io::ErrorKind::AlreadyExists => {}
            Err(error) => return Err(io(error)),
        }
        if !path.symlink_metadata().map_err(io)?.is_dir() {
            return Err("插件数据目录必须是项目内的真实目录。".into());
        }
    }
    Ok(path)
}

pub fn project_file(context: &Context, input: &str) -> Result<PathBuf> {
    let relative = Path::new(input);
    if !matches!(
        relative.extension().and_then(|s| s.to_str()),
        Some("md" | "markdown")
    ) || !relative
        .components()
        .all(|part| matches!(part, Component::Normal(_)))
    {
        return Err("请指定项目内的 Markdown 相对路径。".into());
    }
    let parent = context
        .root
        .join(relative.parent().ok_or("路径无效。")?)
        .canonicalize()
        .map_err(io)?;
    if !parent.starts_with(&context.root) || !parent.is_dir() {
        return Err("文件所在目录必须在当前项目中。".into());
    }
    let path = parent.join(relative.file_name().ok_or("路径无效。")?);
    if path
        .symlink_metadata()
        .is_ok_and(|metadata| !metadata.is_file())
    {
        return Err("Markdown 目标必须是普通文件。".into());
    }
    Ok(path)
}

pub fn transact<T, U>(
    context: &Context,
    name: &str,
    apply: impl FnOnce(&mut T) -> Result<(U, bool)>,
) -> Result<U>
where
    T: Default + DeserializeOwned + Serialize,
{
    let root = directory(context)?;
    let lock = root.join(format!("{name}.lock"));
    if lock
        .symlink_metadata()
        .is_ok_and(|metadata| !metadata.is_file())
    {
        return Err("插件锁必须是普通文件。".into());
    }
    let file = OpenOptions::new()
        .write(true)
        .create(true)
        .truncate(false)
        .open(lock)
        .map_err(io)?;
    FileExt::lock_exclusive(&file).map_err(io)?;
    let path = root.join(format!("{name}.json"));
    let mut state = match path.symlink_metadata() {
        Ok(_) => serde_json::from_str(&bounded(&path, MAX_STATE_BYTES)?).map_err(io)?,
        Err(error) if error.kind() == std::io::ErrorKind::NotFound => T::default(),
        Err(error) => return Err(io(error)),
    };
    let (value, changed) = apply(&mut state)?;
    if changed {
        let bytes = serde_json::to_vec_pretty(&state).map_err(io)?;
        if bytes.len() as u64 > MAX_STATE_BYTES {
            return Err("插件数据超过存储限额。".into());
        }
        let mut draft = tempfile::NamedTempFile::new_in(&root).map_err(io)?;
        draft.write_all(&bytes).map_err(io)?;
        draft.as_file().sync_all().map_err(io)?;
        draft.persist(path).map_err(io)?;
    }
    Ok(value)
}

pub fn create(path: &Path, text: &str) -> Result<()> {
    let parent = path.parent().ok_or("路径无效。")?;
    let mut draft = tempfile::NamedTempFile::new_in(parent).map_err(io)?;
    draft.write_all(text.as_bytes()).map_err(io)?;
    draft.as_file().sync_all().map_err(io)?;
    draft.persist_noclobber(path).map_err(io)?;
    Ok(())
}
