"""Build a disposable, offline Dart project from verified Flutter sources. No tools run here."""
import hashlib
import json
from pathlib import Path
import re
import shutil
import stat
import tarfile
import zipfile

# Flutter stable releases_macos.json, framework fd84ba6db81a704a5cc59ea539c3ecc244c930b3.
# The six test-only hosted dependencies come from the same revision's pubspec.lock.
SDK = 'flutter_macos_arm64_3.50.4-stable.zip'
SHA = '1a2b7f8d79929ac65234d9e779f88be6f7ef94b1244abd694637c371ed72f8ed'
PACKAGES = json.loads(Path(__file__).with_name('flutter_pub.json').read_text())
SOURCES = {'flutter':'flutter/packages/flutter/', 'sky_engine':'flutter/bin/cache/pkg/sky_engine/'}
SOURCE = "import 'package:flutter/widgets.dart';\nWidget buildTitle() => const Text(7);\n"
FIXED = SOURCE.replace('Text(7)', "Text('seven')")


def checked(path, expected):
    if path.is_symlink() or not path.is_file():
        raise ValueError('Expected an ordinary fixture archive')
    stream = path.open('rb')
    if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
        stream.close()
        raise ValueError(f'Unexpected fixture digest for {path.name}')
    stream.seek(0)
    return stream


def selected(name):
    return (name in ('LICENSE', 'pubspec.yaml', 'lib/_embedder.yaml') or
            (name.startswith('lib/') and name.endswith('.dart') and '\\' not in name and ':' not in name
             and all(p and not p.startswith('.') for p in name.split('/'))))


def copy_file(stream, target):
    target.parent.mkdir(exist_ok=True, parents=True)
    with target.open('xb') as out:
        shutil.copyfileobj(stream, out)


def check_embedder(lib):
    # Only the flat, quoted mappings produced by this SDK release are accepted.
    mappings = set()
    for line in (lib/'_embedder.yaml').read_text().splitlines():
        if not line.strip() or line.lstrip().startswith('#') or line == 'embedded_libs:':
            continue
        match = re.fullmatch(r'  "dart:([a-z_]+)": "([a-z0-9_/]+\.dart)"', line)
        if not match or match[1] in mappings or not selected('lib/'+match[2]) or not (lib/match[2]).is_file():
            raise ValueError('Invalid Flutter embedder mapping')
        mappings.add(match[1])
    if not {'core','ui'} <= mappings:
        raise ValueError('Incomplete Flutter embedder mapping')


def prepare(project, assets):
    deps = project/'fixture_packages'
    deps.mkdir()
    with checked(assets/SDK, SHA) as stream, zipfile.ZipFile(stream) as sdk:
        for entry in sdk.infolist():
            for name, prefix in SOURCES.items():
                if entry.filename.startswith(prefix) and selected(leaf := entry.filename[len(prefix):]):
                    if not stat.S_ISREG(entry.external_attr >> 16):
                        raise ValueError('Unexpected Flutter library link')
                    with sdk.open(entry) as src:
                        copy_file(src, deps/name/leaf)
    for name, (version, digest) in PACKAGES.items():
        with checked(assets/f'{name}-{version}.tar.gz', digest) as stream, tarfile.open(fileobj=stream, mode='r:gz') as package:
            for entry in package:
                if selected(entry.name):
                    if not entry.isfile():
                        raise ValueError('Unexpected package link')
                    with package.extractfile(entry) as src:
                        copy_file(src, deps/name/entry.name)
    assert (deps/'flutter/lib/widgets.dart').is_file()
    check_embedder(deps/'sky_engine/lib')
    packages = []
    for name in [*SOURCES, *PACKAGES]:
        manifest = (deps/name/'pubspec.yaml').read_text()
        assert re.search(rf'^name:\s*{name}\s*$', manifest, re.M)
        version = re.search(r'^\s+sdk:\s*["\']?[\^>= ]*(\d+\.\d+)', manifest, re.M)
        if not version:
            raise ValueError(f'Missing SDK version for {name}')
        packages.append({'name':name, 'rootUri':f'../fixture_packages/{name}/',
                         'packageUri':'lib/', 'languageVersion':version[1]})
    config=project/'.dart_tool/package_config.json'
    config.parent.mkdir()
    packages.append({'name':'fixture', 'rootUri':'../', 'packageUri':'lib/', 'languageVersion':'3.14'})
    config.write_text(json.dumps({'configVersion':2, 'packages':packages}))
    (project/'pubspec.yaml').write_text('name: fixture\nenvironment:\n  sdk: ^3.14.0\ndependencies:\n  flutter:\n    sdk: flutter\n')
    (project/'lib').mkdir()
    (project/'lib/title.dart').write_text(SOURCE)
    return config.read_bytes()
