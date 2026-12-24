"""Exercise native extension and panel upgrades in an empty, temporary rpi home."""
from pathlib import Path
import hashlib
import json
import os
import subprocess
import sys
import tarfile
import tempfile


def read(archive):
    with tarfile.open(archive) as package:
        files = {item.name: package.extractfile(item).read() for item in package}
    manifest = json.loads(files['plugin.json'])
    spec = json.loads(files['panels/component.json'])
    assert manifest['version'] == spec['version'] and len(spec['panels']) == 10
    assert all(len(value) <= 65536 for name, value in files.items() if name.endswith('.html'))
    caps = sorted({a['capability'] for a in spec['actions'].values()})
    return files, caps, '\t'.join([manifest['id'], manifest['version'], 'enabled'])


def verify(cli, runtime, previous, archive):
    old, _, old_line = read(previous)
    files, grants, line = read(archive)
    assert len(grants) == 30
    assert {k for k in old if old[k] != files[k]} == {'panels/inbox.html','panels/flow.html','panels/component.json','plugin.json'}
    with tempfile.TemporaryDirectory(prefix='flow-full-install-', dir=os.environ['TMPDIR']) as tmp:
        root = Path(tmp)
        config = root / 'work'
        agent = root / 'agent'
        agent.mkdir()
        env = dict(HOME=tmp, TMPDIR=tmp, RPI_CODING_AGENT_DIR=str(agent), RPI_WORK_CONFIG_DIR=str(config),
                   PATH=f'{runtime.parent}:/usr/bin:/bin', RPI_WORK_RPI_BIN=str(runtime))

        def run(*args):
            return subprocess.run([cli,*args], cwd=root, env=env, text=True, capture_output=True, timeout=30)

        def install(package, omit=None):
            flags = [s for cap in read(package)[1] if cap != omit for s in ('--grant-panel',cap)]
            return run('install',package,*flags)

        result = install(previous)
        assert not result.returncode and old_line in run('list').stdout, result.stderr
        for cap in grants:
            result = install(archive,cap)
            assert result.returncode and cap in result.stdout + result.stderr, (cap,result.stderr)
            assert old_line in run('list').stdout
        result = install(archive)
        assert not result.returncode and line in run('list').stdout, (result.stdout,result.stderr)
        sha = hashlib.sha256(archive.read_bytes()).hexdigest()
        assert (config/'gpui-plugin-tars'/(sha+'.tar')).read_bytes() == archive.read_bytes()
        bundle = json.loads((config/'gpui-plugin-inspectors'/(sha+'.json')).read_bytes())
        assert {f'panels/{k}':v.encode() for k,v in bundle['files'].items()} == {k:v for k,v in files.items() if k.endswith('.html')}
        payload = files['resources/native/macos-aarch64/librpi_agent_flow.dylib']
        assert any(path.read_bytes()==payload for path in root.rglob('*.dylib')), list(root.rglob('*.dylib'))
        print(f'{len(grants)} incomplete grants refused, previous enabled, extension and panels verified',line,sha)


if __name__ == '__main__':
    verify(*(Path(s).resolve(strict=True) for s in sys.argv[1:]))
