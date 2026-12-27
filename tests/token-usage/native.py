"""Exercise a built rpi-context library against a loopback-only streaming fixture."""
import hashlib
import json
import os
from pathlib import Path
import shutil
import sqlite3
from http.server import BaseHTTPRequestHandler, HTTPServer
import subprocess
import sys
import tempfile
import threading
import time
import uuid


class Fixture(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def do_POST(self):
        self.rfile.read(int(self.headers['Content-Length']))
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        for chunk in [
            {'choices': [{'index': 0, 'delta': {'role': 'assistant', 'content': 'demo-output'}}]},
            {'choices': [{'index': 0, 'delta': {}, 'finish_reason': 'stop'}],
             'usage': {'prompt_tokens': 120, 'completion_tokens': 4, 'total_tokens': 124}},
        ]:
            time.sleep(.04)
            self.wfile.write(b'data: ' + json.dumps(dict(chunk, id='test', model='demo', created=1,
                                                         object='chat.completion.chunk')).encode() + b'\n\n')
            self.wfile.flush()
        self.wfile.write(b'data: [DONE]\n\n')


def digest(text):
    return hashlib.sha256(text.encode()).hexdigest()


with tempfile.TemporaryDirectory(dir=os.environ.get('TMPDIR')) as tmp, HTTPServer(('127.0.0.1', 0), Fixture) as server:
    root = Path(tmp)
    agent = root/'agent'
    agent.mkdir()
    library = Path(sys.argv[1]).resolve(strict=True)
    session = str(uuid.uuid4())
    history = '--disabled' not in sys.argv
    export = agent/'extension-snapshots-v1'/digest('rpi-context')
    if history:
        export.mkdir(parents=True)
        (export/'collection.json').write_text(json.dumps({'context':True,'history':True}))
    model = {'api': 'openai-completions', 'apiKey': 'fixture-only',
             'baseUrl': f'http://127.0.0.1:{server.server_port}/v1',
             'models': [{'id': 'demo', 'contextWindow': 131072, 'maxTokens': 256}]}
    (agent/'models.json').write_text(json.dumps({'providers': {'fixture': model}}))
    threading.Thread(target=server.serve_forever, daemon=True).start()
    env = dict(PATH=os.environ['PATH'], RPI_CODING_AGENT_DIR=str(agent), HOME=tmp, TMPDIR=tmp)
    command = [shutil.which('rpi'), '--offline', '--local-only', '--extension', str(library),
               '--session-id', session, '--no-context-files', '--no-skills', '--tools', 'read',
               '--append-system-prompt', '<available_skills>\n<skill>private-skill</skill>\n</available_skills>\n'
               '<project_context>\nprivate-project\n</project_context>\n[OptChat memory] private-marker',
               '--provider', 'fixture', '--model', 'demo']
    path = agent/'extension-snapshots-v1'/digest('rpi-context')/(digest(session)+'.json')
    if '--tui' in sys.argv:
        tui = Path(sys.argv[sys.argv.index('--tui') + 1]).resolve(strict=True)
        command.extend(['--extension', str(tui)])
    if '--rpc' in sys.argv[2:]:
        with subprocess.Popen(command + ['--mode', 'rpc'], cwd=root, env=env, text=True,
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, stderr=subprocess.PIPE) as child:
            timeout = threading.Timer(25, child.kill)
            timeout.start()
            try:
                child.stdin.write(json.dumps(dict(id='sample', type='prompt', message='demo-private-input'))+'\n')
                child.stdin.flush()
                assert any(json.loads(line).get('type') == 'agent_settled' for line in child.stdout)
                child.stdin.close()
                assert child.wait(timeout=5) == 0
            finally:
                timeout.cancel()
                if child.poll() is None:
                    child.kill()
    else:
        result = subprocess.run(command + ['-p', 'demo-private-input'], cwd=root, env=env,
                                capture_output=True, text=True, timeout=25)
        assert result.returncode == 0, result.stderr
    server.shutdown()
    if not history:
        assert not path.exists() and not (export/'stats.db').exists()
        print('PASS: no opt-in, no history or context snapshot')
        sys.exit(0)
    assert (export/'stats.db').is_file()
    with sqlite3.connect(export/'stats.db') as db:
        records = db.execute('SELECT session_id, body FROM panel_events').fetchall()
        assert len(records) == 1 and records[0][0] == session, len(records)
        assert json.loads(records[0][1]) == json.loads(path.read_text())
    assert (export/'revision').exists()
    assert path.exists(), list(agent.rglob('*.json'))
    data = path.read_text()
    assert all(raw not in data for raw in ('fixture-only', 'demo-private-input', 'demo-output', session, 'private-skill', 'private-marker', 'private-project'))
    row = json.loads(data)
    print(row)
    assert row['inputTokens'] == 120 and row['outputTokens'] == 4
    assert row['estimatedTokens']['user'] and row['estimatedTokens']['system']
    assert all(row['estimatedTokens'][k] > 0 for k in ['skills', 'project', 'memory', 'toolDescriptions'])
    assert row['model'] == 'demo' and row['provider'] == 'fixture'
    assert row['latencyMs'] >= row['ttftMs'] > 0 and row['outputTps'] > 0
