"""Service-only test. No desktop install, host mounts, container networking or user project."""
import argparse
import gzip
from http.client import HTTPConnection
import io
import json
import os
from pathlib import Path
import re
import select
import shutil
import socket
import struct
import subprocess
import sys
import tarfile
import tempfile
import threading
import uuid

CHUNK = 65536
HEADER = struct.Struct('!II')
OPEN = CHUNK + 1
LOOPBACK = '127.0.0.1'
# Dedicated unprivileged test identity. Debian's nobody has a non-interactive login shell.
TEST_UID = 65532


def relay(port, source, sink, listener=None):
    """Multiplex browser connections over Docker stdio to one fixed loopback port."""
    peers = {}
    lock = threading.Lock()

    def send(channel, data):
        with lock:
            sink.write(HEADER.pack(channel, OPEN if data is None else len(data)))
            if data:
                sink.write(data)
            sink.flush()

    def forward(channel, peer):
        try:
            while data := peer.recv(CHUNK):
                send(channel, data)
        except OSError:
            pass
        finally:
            if peers.pop(channel, None) is not None:
                peer.close()
                try:
                    send(channel, b'')
                except (ValueError, OSError):
                    pass

    def attach(channel, peer):
        peers[channel] = peer
        threading.Thread(target=forward, args=(channel, peer), daemon=True).start()

    def accept():
        for channel in range(1, 4097):
            try:
                peer, _ = listener.accept()
                if len(peers) >= 48:
                    peer.close()
                    continue
                send(channel, None)
                attach(channel, peer)
            except (OSError, ValueError):
                return

    if listener:
        threading.Thread(target=accept, daemon=True).start()
    while header := source.read(HEADER.size):
        channel, size = HEADER.unpack(header)
        if size == OPEN and listener is None and 1 <= channel <= 4096 and channel not in peers and len(peers)<48:
            attach(channel, socket.create_connection((LOOPBACK, port)))
            continue
        if not 1 <= channel <= 4096 or size > CHUNK:
            raise ValueError('Invalid fixture frame')
        data = source.read(size)
        if len(data) != size:
            raise ValueError('Incomplete fixture frame')
        peer = peers.get(channel)
        if not data:
            if peer is not None:
                peers.pop(channel, None)
                peer.close()
        elif peer:
            try:
                peer.sendall(data)
            except OSError:
                peer.close()


def inside():
    # The runtime and all files live on a disposable, size-limited tmpfs.
    base = Path('/work')
    assert os.getuid() == os.getgid() == TEST_UID and Path.cwd() == base
    source = sys.stdin.buffer
    for name in ['server', 'web']:
        size = int.from_bytes(source.read(8), 'big')
        assert 0 < size < 128 * 1024**2
        with io.BytesIO(source.read(size)) as compressed:
            if name == 'server':
                with gzip.GzipFile(fileobj=compressed) as gz, open(name, 'xb') as output:
                    shutil.copyfileobj(gz, output)
                os.chmod(name, 0o500)
            else:
                with tarfile.open(fileobj=compressed) as archive:
                    archive.extractall(base / name, filter='data')
    home, project = base/'profile', base/'project'
    home.mkdir()
    project.mkdir()
    sample = project / 'fixture.txt'
    sample.write_text('fixture line one\nsecond line\n')
    (project/'moving.txt').write_text('original in Linux\n')
    env = {'PATH': '/usr/local/bin:/usr/bin:/bin', 'HOME': str(home), 'TMPDIR': str(home), 'LANG': 'C.UTF-8', 'SHELL': '/bin/bash'}
    cmd = [str(base/'server'), '--web', '--host', LOOPBACK, '--port', '0', '--no-trust-project',
           '--token', 'auto', '--home', str(home), '--project', str(project), '--web-dir', str(base/'web')]
    service = subprocess.Popen(cmd, env=env, cwd=project, stdin=subprocess.DEVNULL,
                               stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    try:
        port = None
        for _ in range(256):
            line = service.stderr.readline(4096)
            if not line:
                raise RuntimeError('Service terminated during startup')
            match = re.fullmatch(rb'OpenIDEA Web IDE listening on http://127\.0\.0\.1:(\d+)/?', line.strip())
            if match:
                port = int(match[1])
            elif port and line.startswith(f'Access URL with token: http://127.0.0.1:{port}/?token='.encode()):
                credential = line.strip().rsplit(b'=', 1)[1]
                assert 1024 <= port < 65536 and re.fullmatch(rb'[a-zA-Z0-9_-]{32,128}', credential)
                break
        else:
            raise RuntimeError('Missing endpoint')
        def drain():
            while service.stderr.read(CHUNK):
                pass
        threading.Thread(target=drain, daemon=True).start()
        http = HTTPConnection(LOOPBACK, port, timeout=5)
        http.request('GET', '/api/health')
        assert json.load(http.getresponse())['status'] == 'ok'
        http.request('GET', '/boot.js')
        rejected = http.getresponse()
        assert rejected.status == 401
        rejected.read()
        http.close()
        sys.stdout.buffer.write(str(port).encode() + b' ' + credential + b'\n')
        sys.stdout.buffer.flush()
        relay(port, source, sys.stdout.buffer)
        assert sample.read_text() == 'saved in linux\nsecond line\n'
        assert (project/'pty-check.txt').read_bytes() == b'linux-pty-ok'
        assert not (project/'moving.txt').exists()
        assert (project/'moved.txt').read_bytes() == b'original in Linux\n'
        assert not (base/'denied.txt').exists()
    finally:
        service.kill()
        service.wait(timeout=5)


def run(args):
    here = Path(__file__).resolve().parent
    sys.path.insert(0, str(here.parent))
    from server_assets import verify
    from runtime import digest
    spec = json.loads((here.parent/'panels/main.html').read_text().split('>', 1)[1].split('<', 1)[0])
    runtime = args.bundle.resolve(strict=True)/'runtime'
    if runtime.is_symlink() or digest(runtime) != spec['sha256']:
        raise ValueError('Web bundle does not match the local source descriptor')
    server = verify(args.directory, args.target)
    endpoint = subprocess.check_output(['docker','context','inspect','--format','{{.Endpoints.docker.Host}}'],text=True)
    if os.environ.get('DOCKER_HOST') or not endpoint.startswith('unix://'):
        raise RuntimeError('A local Docker socket is required')
    image = subprocess.check_output(['docker','image','inspect','--format','{{.Id}}',args.image],text=True).strip()
    if not re.fullmatch('sha256:[a-f0-9]{64}',image):
        raise RuntimeError('Expected a local image digest')
    name = 'workspace-check-' + uuid.uuid4().hex
    cmd = ['docker','run','-i','--rm','--pull=never','--name',name,'--network','none',
           '--cap-drop','ALL','--security-opt','no-new-privileges','--user',f'{TEST_UID}:{TEST_UID}','--read-only',
           '--pids-limit','160','--memory','1536m','--cpus','2','--tmpfs','/work:rw,exec,nosuid,nodev,size=768m,mode=1777',
           '--workdir','/work','--entrypoint','python',image,'-I','-c',Path(__file__).read_text(),'--inside']
    with tempfile.TemporaryFile() as web:
        with tarfile.open(fileobj=web,mode='w') as archive:
            archive.add(runtime/'web',arcname='.')
        with subprocess.Popen(cmd,stdin=subprocess.PIPE,stdout=subprocess.PIPE) as container, socket.socket() as listener:
            try:
                container.stdin.write(len(server).to_bytes(8,'big'))
                container.stdin.write(server)
                container.stdin.write(web.tell().to_bytes(8,'big'))
                web.seek(0)
                shutil.copyfileobj(web,container.stdin)
                container.stdin.flush()
                if not select.select([container.stdout],[],[],45)[0]:
                    raise TimeoutError('Service startup timed out')
                line = container.stdout.readline(160)
                if not re.fullmatch(rb'\d{4,5} [a-zA-Z0-9_-]{32,128}\n',line):
                    raise RuntimeError('Invalid service response')
                port = int(line.split()[0])
                listener.bind((LOOPBACK,port))
                listener.listen(24)
                threading.Thread(target=relay,args=(port,container.stdout,container.stdin,listener),daemon=True).start()
                host = Path(os.environ.get('RPI_WORK',here.parents[3]/'rpi-work'))
                result = subprocess.run(['node',here/'linux_service.cjs'],input=line,timeout=65,
                                        env={**os.environ,'NODE_PATH':str(host/'tools/node_modules')})
                listener.close()
                container.stdin.close()
                if container.wait(timeout=12) or result.returncode:
                    raise RuntimeError('Browser or container verification failed')
            finally:
                if container.poll() is None:
                    subprocess.run(['docker','rm','-f',name],stdout=subprocess.DEVNULL,timeout=15)
        print(args.target,'verified health, unauthorized denial, WebKit editing, disk readback and shutdown')


if __name__ == '__main__':
    if not __debug__:
        raise RuntimeError('Run tests without optimization')
    if sys.argv[1:]==['--inside']:
        inside()
    else:
        parser=argparse.ArgumentParser(description=__doc__)
        parser.add_argument('directory',type=Path)
        parser.add_argument('bundle',type=Path)
        parser.add_argument('--image',default='python:3.12-slim')
        parser.add_argument('--target',choices=['linux-aarch64','linux-x86_64'],default='linux-aarch64')
        run(parser.parse_args())
