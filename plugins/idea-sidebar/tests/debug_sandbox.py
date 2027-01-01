"""Offline macOS transport checks for candidate debug adapters. No installed project is used."""
import argparse
from contextlib import contextmanager
import errno
import hashlib
import json
import os
from pathlib import Path
import re
import select
import shutil
import signal
import subprocess
import tarfile
import tempfile
import time
import zipfile

HOST = Path(os.environ.get('RPI_WORK', Path(__file__).resolve().parents[4] / 'rpi-work'))
POLICY = HOST / 'apps/work-desktop/src/plugins/ui/provider'
ASSETS = {
    'js.tar.gz': 'e106f4b93e28240a6d02587709c9b243b866f0fa4a2db3fc44d6e7f69bef27d4',
    'python.tgz': 'd48c41b0e03bb060c3a87e18b00e4b1947671fb0286fa6c9066e1637f40c82c8',
    'debugpy-1.8.23-py2.py3-none-any.whl': '3de923cdca73124a59f380cef34fbfd7c04d1b9640128247551959f85a9c9813',
    'node': '83f766c7d54f39f0f8f99bf6ae4364c1db505399c2fb270155d3d975d2789c37',
}


def stage(assets, bundle, runtime):
    for name, digest in ASSETS.items():
        path = bundle / 'runtime/tools/node' if name == 'node' else assets / name
        if path.is_symlink() or not path.is_file():
            raise ValueError(name)
        with path.open('rb') as source:
            if hashlib.file_digest(source, 'sha256').hexdigest() != digest:
                raise ValueError(name)
            source.seek(0)
            if name == 'node':
                with (runtime / name).open('xb') as out:
                    shutil.copyfileobj(source, out)
            elif name.endswith('.whl'):
                with zipfile.ZipFile(source) as wheel:
                    for entry in wheel.namelist():
                        if (entry.startswith('debugpy/') and 'pydevd_attach_to_process' not in entry
                                and entry.endswith(('.py', '.txt', '.json'))):
                            wheel.extract(entry, runtime / 'python/lib/python3.13/site-packages')
            else:
                with tarfile.open(fileobj=source) as tar:
                    for entry in tar:
                        if entry.isfile() and 'site-packages/' not in entry.name and not entry.name.endswith('.node'):
                            tar.extract(entry, runtime, filter='data')
    for exe in [runtime / 'node', runtime / 'python/bin/python3.13']:
        exe.chmod(0o500)
        subprocess.run(['codesign', '--verify', '--strict', exe], check=True)


@contextmanager
def adapter(argv, options):
    with subprocess.Popen(argv, **options, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, start_new_session=True, bufsize=0) as proc:
        try:
            yield proc
        finally:
            for sig in (signal.SIGTERM, signal.SIGKILL):
                try:
                    os.killpg(proc.pid, sig)
                except ProcessLookupError:
                    break
                try:
                    proc.wait(timeout=2)
                except subprocess.TimeoutExpired:
                    continue
            proc.wait(timeout=3)
            for _ in range(30):
                try:
                    os.killpg(proc.pid, 0)
                except ProcessLookupError:
                    break
                time.sleep(0.1)
            else:
                raise RuntimeError('Residual adapter process group')


def receive(proc, data, deadline):
    while True:
        header, sep, body = data.partition(b'\r\n\r\n')
        if sep:
            match = re.fullmatch(rb'Content-Length: ([0-9]{1,7})', header)
            assert match
            size = int(match[1])
            if len(body) >= size:
                del data[:len(header) + 4 + size]
                return json.loads(body[:size])
        if len(data) > 1024 * 1024 or not select.select([proc.stdout], [], [], max(0, deadline-time.monotonic()))[0]:
            raise TimeoutError('DAP response')
        chunk = os.read(proc.stdout.fileno(), 8192)
        if not chunk:
            raise EOFError(f'Adapter exited ({proc.poll()})')
        data.extend(chunk)


def request(proc, data, seq, command, arguments):
    obj = {'seq': seq, 'type': 'request', 'command': command, 'arguments': arguments}
    packet = json.dumps(obj).encode()
    proc.stdin.write(f'Content-Length: {len(packet)}\r\n\r\n'.encode() + packet)
    deadline = time.monotonic() + 30
    while True:
        message = receive(proc, data, deadline)
        if message.get('type') == 'response':
            assert message['request_seq'] == seq and message['command'] == command
            return message


def check(root, assets, bundle):
    project, runtime, profile = [root / key for key in ('project', 'runtime', 'profile')]
    for folder in (project, runtime, profile):
        folder.mkdir(mode=0o700)
    stage(assets, bundle, runtime)
    policy = '\n'.join((POLICY / name).read_text() for name in ('workspace.sb', 'terminal.sb'))
    sandbox = ['/usr/bin/sandbox-exec', '-D', f'RUNTIME={runtime}', '-D', f'PROFILE={profile}',
               '-D', f'PROJECT={project}', '-p', policy]
    options = dict(cwd=project, env={'HOME': str(profile), 'TMPDIR': str(profile), 'PATH': '/usr/bin:/bin'})
    node = [*sandbox, runtime / 'node']
    with adapter([*node, runtime / 'js-debug/src/dapDebugServer.js', '0', '127.0.0.1'], options) as proc:
        if not select.select([proc.stdout], [], [], 10)[0]:
            raise TimeoutError('JS listener')
        address = re.fullmatch(rb'Debug server listening at 127\.0\.0\.1:([0-9]+)\s*', proc.stdout.readline(128))
        assert address, 'JS adapter failed to start'
        probe = "require('node:net').connect(+process.argv[1], '127.0.0.1').on('error', e=>console.log(e.code))"
        result = subprocess.check_output([*node, '-e', probe, address[1]], **options, timeout=8)
        assert result.strip() == b'EPERM' and proc.poll() is None, result
        print('js-debug started on loopback, sandboxed DAP connection rejected (EPERM)', flush=True)
    python = runtime / 'python/bin/python3.13'
    probe = ("import socket; s=socket.socket(); s.bind(('127.0.0.1', 0)); s.listen(1); "
             "print(socket.socket().connect_ex(s.getsockname()))")
    denial = subprocess.check_output([*sandbox, python, '-I', '-B', '-c', probe], **options, timeout=8)
    assert int(denial) == errno.EPERM
    options['env']['DEBUGPY_PROCESS_SPAWN_TIMEOUT'] = '6'
    target = project / 'fixture.py'
    target.write_text('open("executed", "w").close()\n')
    with adapter([*sandbox, python, '-I', '-B', '-m', 'debugpy.adapter'], options) as proc:
        data = bytearray()
        init = request(proc, data, 1, 'initialize', {'adapterID': 'debugpy', 'clientID': 'fixture', 'pathFormat': 'path'})
        assert init['success'] and init['body']['supportsConfigurationDoneRequest']
        print('debugpy initialized over stdio', flush=True)
        launch = request(proc, data, 2, 'launch', {'name': 'fixture', 'type': 'debugpy', 'request': 'launch',
                            'program': str(target), 'cwd': str(project), 'python': [str(python)],
                            'console': 'internalConsole', 'stopOnEntry': True})
        assert not launch['success'], 'Launch behavior changed, check actual breakpoints and update the gate'
        assert 'Timed out waiting for launcher to connect' in launch['message']
        print('debugpy launcher connection timed out, sandbox denies loopback (EPERM)')
    assert not (project / 'executed').exists()


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('assets', type=Path)
    parser.add_argument('bundle', type=Path)
    args = parser.parse_args()
    with tempfile.TemporaryDirectory() as temp:
        check(Path(temp).resolve(), args.assets, args.bundle)
