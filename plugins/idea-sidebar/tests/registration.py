"""Exercise the real WorkrPi registration and tab selection in a disposable profile."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import time
import os
import sys
import subprocess

REPO = Path(__file__).resolve().parents[3]
HOST = Path(os.environ.get('RPI_WORK', REPO.parent / 'rpi-work')).resolve()
sys.path.insert(0, str(REPO / 'tests/official'))
from desktop import test
from install import inspect


def check_desktop_version(binary, host):
    # desktop.py prepares the changelog marker for the source checkout. A
    # different application version can leave a real launch dialog open.
    if binary.parent.name != 'MacOS' or binary.parent.parent.name != 'Contents':
        return
    import plistlib
    import tomllib
    info = plistlib.loads((binary.parent.parent / 'Info.plist').read_bytes())
    manifest = host / 'apps/work-desktop/Cargo.toml'
    version = tomllib.loads(manifest.read_text())['package']['version']
    actual = info.get('CFBundleShortVersionString')
    if not actual or actual != version:
        raise ValueError(f'Desktop version {actual} differs from fixture version {version}. '
                         'Set RPI_WORK to the corresponding source checkout.')


class Candidate:
    panels = [REPO / 'plugins/idea-sidebar']

    def __init__(self, bundle, *, preview_only=False, market=None):
        self.bundle = bundle
        self.market = market
        self.preview_only = preview_only

    def prepare(self, root, env):
        if self.preview_only:
            return
        subprocess.run([sys.executable, self.bundle / 'runtime.py'], cwd=root, env=env, check=True)

    def inspect(self, plugin):
        if self.market:
            archive, expected = self.market
        else:
            archive, = self.bundle.glob('*-local.tar')
        manifest, grants, digest = inspect(archive)
        if self.market and digest != expected:
            raise ValueError('Market TAR changed after validation')
        assert manifest['id'] == plugin and grants == ['desktop.insertDraft', 'desktop.storage.get', 'desktop.storage.set', 'desktop.workspace.context', 'desktop.workspace.follow', 'desktop.workspace.launch', 'desktop.workspace.recovery', 'desktop.workspace.review', 'desktop.workspace.terminal']
        return archive, manifest, grants


class ZipReview:
    """Only request the local trust preview. Never approve an install via desktop tools."""

    def __init__(self, archive, *, check_progress=False, expected=None):
        self.expected = expected
        self.check_progress = check_progress
        self.archive = archive
        self.requests = [
            ('resources.status', {}),
            ('resources.install', {'kind': 'plugin', 'name': 'idea-sidebar', 'source': 'workspace.zip'}),
            *(('resources.status', self.poll) for _ in range(5)),
        ]

    def prepare(self, project):
        copied = project / 'workspace.zip'
        shutil.copyfile(self.archive, copied)
        if self.expected:
            with copied.open('rb') as stream:
                if hashlib.file_digest(stream, 'sha256').hexdigest() != self.expected:
                    raise ValueError('Market ZIP changed after validation')
        self.config = project.parent / 'config'
        self.runtime_writes = False

    def poll(self):
        time.sleep(2)
        self.runtime_writes |= (self.config / 'workspace-runtimes').exists()
        return {}

    def verify(self):
        assert not self.results[0]['form_open']
        assert self.results[1]['status'] == 'preparing_trust_preview'
        states = [(status['pending'], status['form_open']) for status in self.results[2:]]
        print('ZIP preview (pending, form open)', states)
        if self.check_progress:
            assert all(pending or opened for pending, opened in states), states
        assert not self.runtime_writes and not (self.config/'workspace-runtimes').exists()
        assert self.results[-1]['form_open'] and not self.results[-1]['pending']
        print('Workspace ZIP reached the trust preview without installing the runtime')


def market_preview(assets):
    from distribution import PLUGIN, PLATFORM, market_tag, verify_market_documents, verify_tar
    from https_market import checked
    manifest = json.loads((PLUGIN/'plugin.json').read_text())
    panel = json.loads((PLUGIN/'panels/component.json').read_text())
    version = manifest['version']
    base = f'idea-sidebar-{version}'
    (_, tag, _), row = checked(assets)
    preview = tag == market_tag(manifest, True)
    if tag != market_tag(manifest, preview) or row['file'] != f'{base}-workspace-{PLATFORM}.zip':
        raise ValueError('Expected the current release for this platform')
    tar = assets/f'{base}.tar'
    digest = verify_tar(tar, manifest, panel, (PLUGIN/'panels/main.html').read_bytes(), False, preview=preview)
    if digest != row['tarSha256']:
        raise ValueError('Unexpected market TAR')
    archive = assets/row['file']
    verify_market_documents(archive, archive.stem)
    review = ZipReview(archive, check_progress=True, expected=row['sha256'])
    return review, Candidate(assets, preview_only=True, market=(tar, digest))


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('bundle', type=Path)
    preview = parser.add_mutually_exclusive_group()
    preview.add_argument('--market-preview', action='store_true', help='Use the verified market assets directory as bundle and check the ZIP trust preview')
    preview.add_argument('--zip-preview', type=Path, help='Check ZIP review without runtime preinstallation')
    parser.add_argument('--check-preview-progress', action='store_true', help='Also reject false idle status during a local ZIP check')
    parser.add_argument('--cli', type=Path, default=HOST / 'target/debug/rpi-work')
    parser.add_argument('--desktop', type=Path, default=HOST / 'apps/work-desktop/target/debug/work-desktop')
    args = parser.parse_args()
    bundle = args.bundle.resolve(strict=True)
    if args.check_preview_progress and not (args.zip_preview or args.market_preview):
        parser.error('--check-preview-progress requires --zip-preview or --market-preview')
    desktop = args.desktop.resolve(strict=True)
    check_desktop_version(desktop, HOST)
    if args.market_preview:
        review, candidate = market_preview(bundle)
    else:
        review = ZipReview(args.zip_preview.resolve(strict=True), check_progress=args.check_preview_progress) if args.zip_preview else None
        candidate = Candidate(bundle, preview_only=review is not None)
    test(args.cli.resolve(strict=True), desktop, bundle, capture=review, candidates=candidate)
    if review:
        review.verify()
