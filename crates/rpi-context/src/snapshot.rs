use serde_json::Value;
use sha2::{Digest, Sha256};
use std::{
    fs,
    io::{self, Write},
    path::{Path, PathBuf},
};

fn digest(value: &str) -> String {
    format!("{:x}", Sha256::digest(value.as_bytes()))
}

pub(super) fn publish(session: &str, summary: &Value) -> io::Result<()> {
    let root = std::env::var_os("RPI_CODING_AGENT_DIR")
        .map(PathBuf::from)
        .or_else(|| std::env::home_dir().map(|p| p.join(".rpi/agent")))
        .filter(|p| p.is_absolute())
        .ok_or_else(|| io::Error::other("agent directory unavailable"))?;
    publish_at(&root, session, summary)
}

fn publish_at(root: &Path, session: &str, summary: &Value) -> io::Result<()> {
    let mut dir = root.to_owned();
    for part in [
        "extension-snapshots-v1".to_owned(),
        digest(env!("CARGO_PKG_NAME")),
    ] {
        dir.push(part);
        match fs::create_dir(&dir) {
            Ok(()) => (),
            Err(e)
                if e.kind() == io::ErrorKind::AlreadyExists
                    && fs::symlink_metadata(&dir)?.is_dir() => {}
            Err(e) => return Err(e),
        }
    }
    let mut tmp = tempfile::NamedTempFile::new_in(&dir)?;
    serde_json::to_writer(&mut tmp, summary)?;
    tmp.flush()?;
    tmp.persist(dir.join(format!("{}.json", digest(session))))?;
    Ok(())
}
