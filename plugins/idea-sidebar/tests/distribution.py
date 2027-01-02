"""Verify the local and market ZIPs and both TARs against the current reviewed source tree."""
import argparse
import hashlib
import io
import json
from pathlib import Path
import sys
import tarfile
import zipfile

PLUGIN = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLUGIN))
from build_runtime import PLATFORM, descriptor
from workspace_bundle import DOCUMENTS as MARKET_DOCS, runtime_summary
from release import verify_index
from runtime import digest

DOCUMENTS = ('README.md', 'README.en.md', 'LICENSE', 'NOTICE', 'THIRD_PARTY_LICENSES.md', 'runtime.py')
INDEX = 'plugin-dependencies.json'


def require(condition, message):
    if not condition:
        raise ValueError(message)


def checksum(path):
    with path.open('rb') as stream:
        actual = hashlib.file_digest(stream, 'sha256').hexdigest()
    require(path.with_name(path.name+'.sha256').read_text().strip() == f'{actual}  {path.name}',
            f'Invalid checksum for {path.name}')
    return actual


def market_tag(manifest, preview=False):
    suffix = '-preview' if preview else ''
    return f"{manifest['id']}-v{manifest['version']}{suffix}"


def verify_tar(path, manifest, panel, html, local, *, preview=False):
    archive_sha = checksum(path)
    expected = {k: v for k, v in manifest.items() if k not in ('screenshotCapture','nameEn','descriptionZh','descriptionEn')}
    if local:
        expected['engines'] = {'work':'>=0.1.93, <0.2.0'}
    with tarfile.open(fileobj=io.BytesIO(path.read_bytes()), mode='r:') as archive:
        require(sorted(archive.getnames()) == ['panels/component.json','panels/main.html','plugin.json'] and
                all(item.isfile() for item in archive), 'Unexpected TAR content')
        require(json.load(archive.extractfile('plugin.json')) == expected, 'Manifest mismatch')
        require(json.load(archive.extractfile('panels/component.json')) == panel, 'Component mismatch')
        require(archive.extractfile('panels/main.html').read() == html, 'Descriptor mismatch')
    index = json.loads((path.parent/INDEX).read_text())
    expected_index = {'schemaVersion':1, 'plugins':[{
        'id':manifest['id'], 'version':manifest['version'], 'engines':expected['engines'],
        'dependencies':[], 'resources':[],
        'panelCapabilities':sorted(action['capability'] for action in panel['actions'].values()),
    }]}
    if not local:
        expected_index['releaseTag'] = market_tag(manifest, preview)
    require(index == expected_index, 'Dependency index mismatch')
    return archive_sha


def checked_runtime(bundle, expected_tar=None):
    """Pin a previous release to a separately verified TAR, or use the current source descriptor."""
    runtime = bundle / 'runtime'
    require(runtime.is_dir() and not runtime.is_symlink(), 'Invalid runtime directory')
    if expected_tar is None:
        entry = (PLUGIN / 'panels/main.html').read_bytes()
    else:
        archives = list(bundle.glob('*-local.tar'))
        require(len(archives) == 1, 'Expected a single local TAR')
        archive = archives[0]
        require(not archive.is_symlink() and archive.is_file(), 'Invalid local TAR')
        with archive.open('rb') as stream:
            data = stream.read(1024 * 1024 + 1)
        require(len(data) <= 1024 * 1024 and hashlib.sha256(data).hexdigest() == expected_tar,
                'Local TAR differs from pinned release')
        with tarfile.open(fileobj=io.BytesIO(data), mode='r:') as tar:
            entries = [m for m in tar if m.name == 'panels/main.html']
            require(len(entries) == 1 and entries[0].isfile() and entries[0].size <= 65536,
                    'Invalid workspace descriptor')
            entry = tar.extractfile(entries[0]).read()
    require(entry == descriptor(digest(runtime)).encode(), 'Unexpected runtime digest or descriptor')
    return runtime


def runtime_argument():
    parser = argparse.ArgumentParser()
    parser.add_argument('bundle', type=Path)
    parser.add_argument('--expected-tar-sha256', help='Previously reviewed local TAR digest for a historical bundle')
    args = parser.parse_args()
    return checked_runtime(args.bundle.resolve(strict=True), args.expected_tar_sha256)


def verify_market_documents(archive, root):
    with zipfile.ZipFile(archive) as zipped:
        for key in MARKET_DOCS:
            expected = (PLUGIN/key).read_bytes()
            item = zipped.getinfo(root+'/'+key)
            require(item.file_size == len(expected) and zipped.read(item) == expected,
                    f'Market document mismatch: {key}')


def verify(dist, *, preview=False):
    manifest = json.loads((PLUGIN/'plugin.json').read_text())
    panel = json.loads((PLUGIN/'panels/component.json').read_text())
    html = (PLUGIN/'panels/main.html').read_bytes()
    require(manifest['id'] == panel['id'] == 'idea-sidebar' and manifest['version'] == panel['version'],
            'Inconsistent source version')
    require(len(panel['actions']) == 9 and all(a.get('localOnly') is True for a in panel['actions'].values()),
            'Review workspace permissions')
    name = f"{manifest['id']}-{manifest['version']}"
    base = dist/f'{name}-{PLATFORM}'
    local = base/f'{base.name}-local.tar'
    assets_dir = dist/(name+'-preview' if preview else name)
    market_tar = assets_dir/f'{name}.tar'
    local_sha = verify_tar(local, manifest, panel, html, True)
    market_sha = verify_tar(market_tar, manifest, panel, html, False, preview=preview)
    path = dist/(base.name+'.zip')
    require(path.stat().st_size <= 512*1024**2, 'ZIP too large')
    sha = checksum(path)
    with zipfile.ZipFile(path) as archive:
        root = base.name+'/'
        prefix = root+'runtime/'
        expected = {doc:(PLUGIN/doc).read_bytes() for doc in DOCUMENTS}
        for extra in (local.name, local.name+'.sha256', INDEX, 'runtime.sha256'):
            expected[extra] = (base/extra).read_bytes()
        require(sorted(n for n in archive.namelist() if not n.startswith(prefix)) ==
                sorted(root+n for n in expected), 'Unexpected companion files')
        for key, data in expected.items():
            item = archive.getinfo(root+key)
            require(item.file_size == len(data) and archive.read(item) == data, f'Unexpected {key}')
        runtime, count, size = runtime_summary(archive, prefix)
        require(expected['runtime.sha256'] == (runtime+'\n').encode() and
                html == descriptor(runtime).encode(), 'ZIP runtime does not match the descriptor')
    tag = market_tag(manifest, preview)
    assets = verify_index(assets_dir, tag)
    market = assets_dir/f'{name}-workspace-{PLATFORM}.zip'
    require(market.name in assets, 'Missing market workspace ZIP')
    verify_market_documents(market, market.stem)
    print(f'{market.name} {assets[market.name]} ({len(assets)} verified market assets)')
    print(f'{path.name} {sha}\nruntime {runtime} ({count} files, {size} bytes)')
    return dict(version=manifest['version'], local=local_sha, market=market_sha, bundle=path,
                zip_sha=sha, market_zip_sha=assets[market.name], runtime=runtime, count=count, size=size)


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--dist', type=Path, default=PLUGIN.parents[1]/'dist')
    parser.add_argument('--preview', action='store_true', help='Verify the prerelease channel instead of stable')
    args = parser.parse_args()
    verify(args.dist, preview=args.preview)
