"""Test a portable TAR with a public rpi-work binary in fresh local profiles."""
import hashlib
import json
import os
from pathlib import Path
import subprocess
import sys
import tarfile
import tempfile


def verify(cli, archive):
    with tarfile.open(archive) as package:
        files = {entry.name: package.extractfile(entry).read() for entry in package}
    manifest = json.loads(files['plugin.json'])
    spec = json.loads(files['panels/component.json'])
    grants = sorted({entry['capability'] for entry in spec['actions'].values()})
    assert len(grants) == 12 and not any('AgentFlow' in name for name in grants)
    assert manifest['id'] == 'rpi-agent-flow' and manifest['version'] == spec['version']
    assert len(spec['panels']) == 10
    assert all(len(value) <= 65536 for value in files.values())
    with tempfile.TemporaryDirectory(prefix='flow-install-', dir=os.environ.get('TMPDIR')) as root:
        config = Path(root) / 'config'
        env = dict(os.environ, HOME=root, RPI_WORK_CONFIG_DIR=str(config))

        def run(*args):
            return subprocess.run([cli, *args], cwd=root, env=env, text=True,
                                  capture_output=True, timeout=30)

        def install(omit=None):
            flags = [arg for cap in grants if cap != omit for arg in ('--grant-panel', cap)]
            return run('install', archive, *flags)

        for cap in grants:
            result = install(cap)
            assert result.returncode and cap in result.stdout + result.stderr, (cap, result.stderr)
        result = install()
        assert result.returncode == 0, result.stderr
        line = '\t'.join([manifest['id'], spec['version'], 'enabled'])
        assert line in run('list').stdout
        data = archive.read_bytes()
        sha = hashlib.sha256(data).hexdigest()
        assert (config / 'gpui-plugin-tars' / (sha + '.tar')).read_bytes() == data
        bundle = json.loads((config / 'gpui-plugin-inspectors' / (sha + '.json')).read_bytes())
        assert {f'panels/{k}': v.encode() for k, v in bundle['files'].items()} == {
            k: v for k, v in files.items() if k.endswith('.html')
        }
        print(line, sha)


if __name__ == '__main__':
    verify(Path(sys.argv[1]).resolve(strict=True), Path(sys.argv[2]).resolve(strict=True))
