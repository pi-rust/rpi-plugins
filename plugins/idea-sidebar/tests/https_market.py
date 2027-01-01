"""Test a real release with the desktop test binary and a process-local HTTPS root."""
import argparse
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import re
from pathlib import Path
import shutil
import ssl
import subprocess
import sys
import tempfile
import threading
import time

sys.path.insert(0, str(Path(__file__).resolve().parents[3]/'scripts'))
from release import verify_index
from workspace_bundle import INDEX


class Handler(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_GET(self):
        parts = self.path.strip('/').split('/')
        mode = self.server.root/'mode'
        next_release = mode.exists() or not self.server.previous
        assets, tag, names = self.server.current if next_release else self.server.previous
        if (len(parts) != 4 or parts[-1] not in names or
                (parts[1:3] != ['download',tag] and parts != ['delta','latest','download','plugin-index.json'])):
            self.server.unexpected = True
            self.send_error(404)
            return
        scenario, _, _, name = parts
        if scenario == 'withdrawn' and (self.server.root/'withdraw').exists():
            self.send_error(410)
            return
        payload = assets/name
        size = payload.stat().st_size
        if name.endswith('.zip'):
            self.server.requested.add(scenario)
            if scenario == 'redirect':
                self.send_response(302)
                self.send_header('Location','/denied')
                self.end_headers()
                return
        if scenario == 'delta' and name.endswith('.zip') and next_release:
            kind = mode.read_text()
            bounds = re.fullmatch(r'bytes=(\d+)-(\d+)',self.headers.get('Range',''))
            if not bounds:
                self.server.unexpected = True
                self.send_error(400)
                return
            start,end = map(int,bounds.groups())
            if not 0 <= start <= end < size:
                self.send_error(416)
                return
            self.server.requested.add(kind)
            if kind != 'full':
                length = end-start+1
                self.send_response(206)
                self.send_header('Content-Length',str(length))
                self.send_header('Content-Range',f'bytes {start+int(kind=="invalid")}-{end}/{size}')
                self.end_headers()
                if kind=='invalid':
                    return
                with payload.open('rb') as stream:
                    stream.seek(start)
                    self.server.transferred += length
                    while length:
                        block=stream.read(min(65536,length))
                        if not block:
                            raise RuntimeError('Truncated fixture')
                        self.wfile.write(block)
                        length-=len(block)
                return
        self.send_response(200)
        self.send_header('Content-Length',str(size))
        self.end_headers()
        try:
            with payload.open('rb') as stream:
                if name.endswith('.zip') and scenario in ('short','cancel'):
                    self.wfile.write(stream.read(65536))
                    self.wfile.flush()
                    if scenario == 'cancel':
                        time.sleep(1)
                    return
                shutil.copyfileobj(stream, self.wfile, 65536)
        except (BrokenPipeError, ConnectionResetError, ssl.SSLError):
            pass


def certificate(root):
    def openssl(*args):
        subprocess.run(['openssl',*args],cwd=root,check=True,timeout=30,
                       stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL)
    openssl('req','-x509','-newkey','rsa:2048','-nodes','-days','1','-subj','/CN=Workspace fixture CA',
            '-addext','basicConstraints=critical,CA:TRUE','-keyout','ca.key','-out','ca.pem')
    openssl('req','-newkey','rsa:2048','-nodes','-subj','/CN=127.0.0.1',
            '-keyout','leaf.key','-out','leaf.csr')
    (root/'extensions').write_text('subjectAltName=IP:127.0.0.1\nbasicConstraints=CA:FALSE\nextendedKeyUsage=serverAuth\n')
    openssl('x509','-req','-in','leaf.csr','-CA','ca.pem','-CAkey','ca.key','-CAcreateserial',
            '-days','1','-extfile','extensions','-out','leaf.pem')
    context = ssl.SSLContext(ssl.PROTOCOL_TLS_SERVER)
    context.load_cert_chain(root/'leaf.pem',root/'leaf.key')
    return context


def checked(assets):
    tag = json.loads((assets/'plugin-index.json').read_bytes())['releaseTag']
    approved = verify_index(assets,tag)
    row, = json.loads((assets/INDEX).read_bytes())['workspaces']
    tar, = (name for name in approved if name.endswith('.tar'))
    if row['tarSha256'] != approved[tar]:
        raise ValueError('Mismatched release archive')
    return (assets,tag,{'plugin-index.json',INDEX,tar,row['file']}),row


def run(binary, assets, previous):
    current,row = checked(assets)
    prior,old = checked(previous) if previous else (None,None)
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1',0), Handler) as server:
        root = Path(tmp).resolve()
        for sub in ('home','tmp','config','work'):
            (root/sub).mkdir()
        server.root,server.current,server.previous = root,current,prior
        server.transferred = 0
        server.requested,server.unexpected = set(),False
        server.socket = certificate(root).wrap_socket(server.socket,server_side=True)
        thread = threading.Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            env = dict(HOME=str(root/'home'),TMPDIR=str(root/'tmp'),PATH='/usr/bin:/bin',
                       RPI_WORK_CONFIG_DIR=str(root/'config'),RPI_WORK_HOME=str(root/'work'),
                       RPI_WORK_TLS_TRUST='exclusive',RPI_CA_BUNDLE_FILE=str(root/'ca.pem'),
                       WORK_WORKSPACE_MARKET_TAG=current[1], WORK_WORKSPACE_MARKET_TAR=row['tarSha256'],
                       WORK_WORKSPACE_MARKET_TLS_PORT=str(server.server_address[1]))
            test='workspace_zip_market_https'
            if previous:
                env['WORK_WORKSPACE_MARKET_PREVIOUS']=old['tarSha256']
                test='workspace_zip_market_delta'
            subprocess.run([binary,test,'--test-threads=1','--nocapture'],
                           cwd=root,env=env,timeout=480,check=True)
            if previous:
                reused=int((root/'passed').read_text())
                if (server.unexpected or server.requested!={'delta','full','invalid','range'}
                        or reused<=0 or server.transferred+reused!=row['size']):
                    raise RuntimeError('Incomplete or inconsistent incremental transfer')
                print('Verified incremental update and rollback, downloaded',server.transferred,'reused',reused)
                return
            if (root/'passed').read_bytes()!=b'ok' or server.unexpected or server.requested != {
                    'redirect','short','cancel','withdrawn','approve'}:
                raise RuntimeError('Incomplete HTTPS market coverage')
        finally:
            server.shutdown()
            thread.join(timeout=5)
        print('Verified exclusive TLS, redirect denial, short transfer, cancellation, withdrawal, registration and cleanup')


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('binary',type=Path)
    parser.add_argument('assets',type=Path)
    parser.add_argument('--previous',type=Path)
    args=parser.parse_args()
    run(args.binary.resolve(strict=True),args.assets.resolve(strict=True),args.previous)
