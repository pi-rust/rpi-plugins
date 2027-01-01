"""Stage the native Java analyzer, read-only library data, notices and corresponding source."""
import gzip
import hashlib
from pathlib import Path
import re
import shutil
import subprocess
import tarfile

HERE = Path(__file__).resolve().parent
# l0ng-ai/java-analyzer v0.3.41 and Eclipse Temurin jdk-21.0.13.1+2, macOS ARM64.
SERVER = '1d6cff7e5b48c64a5f6716ad887c4c33814762dc51e6d1cf716a6f2697ce1f70'
BINARY = '5220ae844f9aca131ac709ba0ba8a8898487256a942dc052f5ed3c22c139242b'
LICENSE = 'e35063030f001748fb235e5de7d9a56bb7f1aa71728e1ffa24731476c8ceb78a'
JRE = '848feb1906c7de79de4f8391636042193fbd46eff86e26299506c4656f62c260'
MODULES = '3be79ad3e6b39837bb181213f800cdfeb746aa2fbedf08476e4971d7c8db1259'
SOURCES = '427e3eaec042f61c93258b5a42c86f3ddbad45a2ba95132dd4a3e3c07414bc8c'
PREFIX = 'jdk-21.0.13.1+2-jre/Contents/Home/'


def check(path, expected):
    if path.is_symlink() or not path.is_file():
        raise ValueError(f'Invalid Java input {path.name}')
    with path.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
            raise ValueError(f'Unexpected Java SHA-256 for {path.name}')


def include(path):
    return path in ('release', 'lib/modules') or bool(re.fullmatch(
        r'legal/[a-z][a-z0-9.]*/[a-zA-Z0-9_][a-zA-Z0-9_.-]*', path))


def stage_analyzer(tools, assets):
    archive = assets/'java-analyzer-macos-aarch64.gz'
    jre = assets/'OpenJDK21U-jre_aarch64_mac_hotspot_21.0.13.1_2.tar.gz'
    license_file = HERE/'lsp/LICENSE-java-analyzer'
    for path, expected in [(archive, SERVER), (jre, JRE), (license_file, LICENSE)]:
        check(path, expected)
    root = tools/'java'
    root.mkdir()
    binary = root/'java-analyzer'
    with gzip.open(archive) as src, binary.open('xb') as dst:
        shutil.copyfileobj(src, dst)
    check(binary, BINARY)
    if subprocess.check_output(['lipo', '-archs', binary], text=True).strip() != 'arm64':
        raise ValueError('Unexpected java-analyzer architecture')
    subprocess.run(['codesign', '--verify', '--strict', binary], check=True)
    # The analyzer reads lib/modules directly. Do not ship a JVM or execute an installer.
    copied = 0
    with tarfile.open(jre, 'r:gz') as tar:
        for item in tar:
            if not item.name.startswith(PREFIX):
                continue
            name = item.name[len(PREFIX):]
            if not include(name):
                continue
            if not item.isfile():
                raise ValueError('Expected ordinary Java library data')
            dest = root/name
            dest.parent.mkdir(parents=True, exist_ok=True)
            with tar.extractfile(item) as src, dest.open('xb') as out:
                shutil.copyfileobj(src, out)
            copied += 1
    if copied != 180 or not (root/'legal/java.base/LICENSE').is_file():
        raise ValueError('Review Temurin library and license set')
    check(root/'lib/modules', MODULES)
    shutil.copyfile(license_file, root/license_file.name)
    shutil.copyfile(HERE/'src/java-language.sh', tools/'java-analyzer')


def stage_java(tools, assets):
    source = assets/'OpenJDK21U-jdk-sources_21.0.13.1_2.tar.gz'
    check(source, SOURCES)
    stage_analyzer(tools, assets)
    target = tools/'java'/source.name
    shutil.copyfile(source, target)
    check(target, SOURCES)
