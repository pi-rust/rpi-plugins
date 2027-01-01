"""Verify and install an offline workspace runtime under the WorkrPi configuration root."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import sys
import tempfile


def digest(root):
    result = hashlib.sha256()
    for file in sorted(root.rglob('*'), key=lambda f: f.relative_to(root).as_posix().encode()):
        if file.is_symlink() or not (file.is_file() or file.is_dir()):
            raise ValueError('Unexpected runtime entry')
        if file.is_dir():
            continue
        result.update(file.relative_to(root).as_posix().encode() + b'\0')
        result.update(file.stat().st_size.to_bytes(8, 'big'))
        with file.open('rb') as stream:
            for data in iter(lambda: stream.read(1024 * 1024), b''):
                result.update(data)
    return result.hexdigest()


def configuration():
    if override := os.environ.get('RPI_WORK_CONFIG_DIR'):
        return Path(override)
    if override := os.environ.get('RPI_WORK_HOME'):
        return Path(override) / 'config'
    legacy = Path.home() / 'Library/Application Support/rpi-work'
    return legacy if legacy.exists() else Path.home() / '.rpi/workrpi/config'


def install(source, expected, config, remove=False):
    if not config.is_absolute() or len(expected) != 64 or any(c not in '0123456789abcdef' for c in expected):
        raise ValueError('Invalid configuration path or SHA-256')
    parent = config / 'workspace-runtimes' / 'idea-sidebar'
    target = parent / expected
    if any(p.is_symlink() for p in [parent.parent, parent, target]):
        raise ValueError('Refusing symlinked runtime directories')
    if target.exists():
        if digest(target) != expected:
            raise ValueError('Installed files changed. Leaving the runtime intact.')
        if remove:
            shutil.rmtree(target)
        return target
    if remove:
        raise ValueError('Runtime is not installed')
    if source.is_symlink() or digest(source) != expected:
        raise ValueError('Unexpected runtime checksum')
    parent.mkdir(parents=True, exist_ok=True)
    with tempfile.TemporaryDirectory(dir=parent) as tmp:
        stage = Path(tmp) / 'stage'
        shutil.copytree(source, stage, symlinks=True)
        if digest(stage) != expected:
            raise ValueError('Changed while copying')
        stage.rename(target)
    if digest(target) != expected:
        raise ValueError('Unable to verify installation')
    return target


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--remove', action='store_true', help='Remove this exact runtime after uninstalling the plugin')
    args = parser.parse_args()
    root = Path(__file__).resolve().parent
    if sys.platform != 'darwin' or os.uname().machine != 'arm64':
        parser.error('This preview requires macOS on Apple silicon')
    expected = (root / 'runtime.sha256').read_text().strip()
    target = install(root / 'runtime', expected, configuration(), args.remove)
    print('Removed' if args.remove else 'Installed and verified', target)
