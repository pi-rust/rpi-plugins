"""Pinned macOS/arm64 Go tools for OpenIDEA. No installation in a user profile."""
import argparse
import hashlib
import os
from pathlib import Path
import shutil
import subprocess
import tarfile
import tempfile

SDK = 'fc3e42ad253316ca380b8c79650e5949a2070035240bcba14020400eef19d2b0'
GOPLS = 'd8ecbc3ffe36065e1ce987105a0d1810d25185601f5073a62d6d8721d72d2eeb'
MODULE = 'golang.org/x/tools/gopls@v0.25.0'


def check(path, expected):
    if path.is_symlink() or not path.is_file():
        raise ValueError('Expected a regular Go artifact')
    with path.open('rb') as file:
        if hashlib.file_digest(file, 'sha256').hexdigest() != expected:
            raise ValueError(f'Unexpected Go artifact digest for {path.name}')


def include(name):
    parts = name.split('/')
    if any(p in ('', '.', '..', 'testdata') for p in parts) or name.endswith('_test.go'):
        return False
    if name.startswith('src/cmd/'):
        return parts[-1] in ('LICENSE', 'PATENTS', 'NOTICE', 'COPYING')
    return (name in ('LICENSE', 'PATENTS', 'VERSION', 'go.env', 'bin/go', 'bin/gofmt')
            or name.startswith(('src/', 'pkg/tool/darwin_arm64/', 'pkg/include/', 'lib/time/')))


def stage_go(tools, sdk, gopls):
    check(sdk, SDK)
    check(gopls, GOPLS)
    root = tools/'go'
    root.mkdir()
    with tarfile.open(sdk, 'r:gz') as archive:
        for item in archive:
            if not item.name.startswith('go/') or not item.isfile() or not include(item.name[3:]):
                continue
            dest = tools/item.name
            dest.parent.mkdir(parents=True, exist_ok=True)
            with archive.extractfile(item) as src, dest.open('xb') as out:
                shutil.copyfileobj(src, out)
    shutil.copyfile(gopls, root/'bin/gopls')
    check(root/'bin/gopls', GOPLS)
    for binary in [*sorted((root/'bin').iterdir()), *sorted((root/'pkg/tool/darwin_arm64').iterdir())]:
        if subprocess.check_output(['lipo','-archs',binary], text=True).strip() != 'arm64':
            raise ValueError('Unexpected Go tool architecture')
        subprocess.run(['codesign','--verify','--strict',binary], check=True)
    here = Path(__file__).resolve().parent
    shutil.copyfile(here/'lsp/GOPLS-LICENSES.txt',root/'GOPLS-LICENSES.txt')
    shutil.copyfile(here/'src/go-language.sh',tools/'gopls')


def build_gopls(sdk, out):
    check(sdk, SDK)
    if out.exists() or out.is_symlink():
        raise ValueError('Use a new gopls output file')
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp).resolve()
        with tarfile.open(sdk, 'r:gz') as archive:
            archive.extractall(root, filter='data')
        env = {key:os.environ[key] for key in ('HTTPS_PROXY','HTTP_PROXY','NO_PROXY') if key in os.environ}
        for name in ('home', 'tmp', 'bin', 'cache', 'modules'):
            (root/name).mkdir()
        env.update(HOME=str(root/'home'), TMPDIR=str(root/'tmp'), PATH=f'{root}/go/bin:/usr/bin:/bin',
                   GOROOT=str(root/'go'), GOBIN=str(root/'bin'), GOCACHE=str(root/'cache'),
                   GOMODCACHE=str(root/'modules'), GOENV='off', CGO_ENABLED='0', GOTOOLCHAIN='local',
                   GOPROXY='https://proxy.golang.org', GOSUMDB='sum.golang.org')
        subprocess.run([root/'go/bin/go','install','-p=4','-trimpath','-buildvcs=false','-ldflags=-s -w',MODULE],
                       cwd=root, env=env, check=True)
        binary = root/'bin/gopls'
        check(binary, GOPLS)
        with binary.open('rb') as src, out.open('xb') as dest:
            shutil.copyfileobj(src, dest)
        check(out, GOPLS)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('sdk', type=Path)
    parser.add_argument('out', type=Path)
    args = parser.parse_args()
    build_gopls(args.sdk, args.out)
