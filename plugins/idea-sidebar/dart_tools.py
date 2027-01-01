"""Stage only the verified Dart analysis server, AOT runtime and SDK library sources."""
import hashlib
from pathlib import Path
import shutil
import stat
import subprocess
import zipfile

# https://storage.googleapis.com/dart-archive/channels/stable/release/3.14.5/sdk/dartsdk-macos-arm64-release.zip.sha256sum
ARCHIVE = 'd2d889b38065b497a713ec766c88c73e2f057a3f47b0217b003e3aadcecbb57f'
BINARIES = {
    'bin/dartaotruntime': '5229acbe8d8a5ca0b9804bfe9062d6851cbc310aa4f88ee2c4777775d0424fc9',
    'bin/snapshots/analysis_server_aot.dart.snapshot': '8e78e23eeabb7c4a59c9b7c9fd334179eb5f6cb826bf6a6b2fb4d21ebd5e2f6c',
}
FILES = {'LICENSE', 'README', 'version', 'revision', 'sdk_packages.yaml', 'lib/libraries.json',
         'lib/_internal/fix_data.yaml', 'lib/_internal/allowed_experiments.json',
         'lib/_internal/sdk_library_metadata/pubspec.yaml'}


def include(name):
    return name in BINARIES or name in FILES or (
        name.startswith('lib/') and name.endswith('.dart') and '\\' not in name and ':' not in name
        and all(part and not part.startswith('.') for part in name.split('/')))


def stage_dart(tools, archive):
    if archive.is_symlink() or not archive.is_file():
        raise ValueError('Invalid Dart archive')
    root = tools/'dart'
    with archive.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != ARCHIVE:
            raise ValueError('Unexpected Dart SHA-256')
        stream.seek(0)
        root.mkdir()
        copied = set()
        with zipfile.ZipFile(stream) as sdk:
            for entry in sdk.infolist():
                if not entry.filename.startswith('dart-sdk/'):
                    continue
                name = entry.filename[len('dart-sdk/'):]
                if not include(name):
                    continue
                if not stat.S_ISREG(entry.external_attr >> 16) or name in copied:
                    raise ValueError('Unexpected SDK entry')
                target = root/name
                target.parent.mkdir(parents=True, exist_ok=True)
                with sdk.open(entry) as source, target.open('xb') as dest:
                    shutil.copyfileobj(source, dest)
                copied.add(name)
    if len(copied) != 481 or not FILES.issubset(copied) or (root/'version').read_text().strip() != '3.14.5':
        raise ValueError('Review Dart SDK contents')
    for name, expected in BINARIES.items():
        binary = root/name
        with binary.open('rb') as stream:
            if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
                raise ValueError('Unexpected Dart executable')
        if subprocess.check_output(['lipo', '-archs', binary], text=True).strip() != 'arm64':
            raise ValueError('Unexpected Dart architecture')
        subprocess.run(['codesign', '--verify', '--strict', binary], check=True)
    shutil.copyfile(Path(__file__).parent/'src/dart-language.sh', tools/'workrpi-dart')
