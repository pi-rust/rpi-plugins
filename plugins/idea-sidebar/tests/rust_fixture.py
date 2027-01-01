"""Stage a project-local Rust library for the offline rust-project.json test only."""
import hashlib
import io
from pathlib import Path
import shutil
import tarfile

# https://static.rust-lang.org/dist/2026-12-24/rust-src-1.101.0.tar.xz
SHA = '3b07a7dead424a5f21ed8a09e5b6547180db934f1236b89ad3cd72a2df677256'
PREFIX = 'rust-src-1.101.0/rust-src/lib/rustlib/src/rust/library/'


def prepare(project: Path, archive: Path):
    if archive.is_symlink() or not archive.is_file() or archive.stat().st_size != 6031636:
        raise ValueError('Expected the Rust 1.101.0 source archive')
    data = archive.read_bytes()
    if hashlib.sha256(data).hexdigest() != SHA:
        raise ValueError('Unexpected rust-src digest')
    root = project/'rust-sources'/'library'
    root.parent.mkdir()
    with tarfile.open(fileobj=io.BytesIO(data), mode='r:xz') as package:
        for item in package:
            if not item.name.startswith(PREFIX) or item.isdir():
                continue
            name = item.name[len(PREFIX):]
            if not item.isfile() or any(c in name for c in ':\\') or any(p in ('','..','.') for p in name.split('/')):
                raise ValueError('Invalid Rust library path')
            if not name.endswith('.rs'):
                continue
            target = root/name
            target.parent.mkdir(parents=True,exist_ok=True)
            with package.extractfile(item) as src, target.open('xb') as output:
                shutil.copyfileobj(src, output)
    if not all((root/name/'src/lib.rs').is_file() for name in ('core','alloc','std')):
        raise ValueError('Incomplete Rust library')
    return str(root.relative_to(project))
