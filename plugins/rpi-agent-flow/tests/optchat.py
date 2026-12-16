"""Exercise an existing OptChat extension in a temporary project on loopback."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


class Fixture(BaseHTTPRequestHandler):
    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        names = {t['function']['name'] for t in req.get('tools', [])}
        assert {'search', 'zoom'} <= names, names
        rows = [m for m in req['messages'] if m['role'] == 'tool']
        self.server.results = [m['content'] for m in rows]
        reason, delta = 'stop', {'content': 'ok'}
        if len(rows) < 2:
            name, args = [('search', {'text': 'invoice-fixture'}), ('zoom', {'id': 0})][len(rows)]
            reason = 'tool_calls'
            delta = {'tool_calls': [{'index': 0, 'id': 'call_' + name, 'type': 'function',
                     'function': {'name': name, 'arguments': json.dumps(args)}}]}
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        for data, finish in [({'role': 'assistant'}, None), (delta, None), ({}, reason)]:
            chunk = {'id': 'local', 'object': 'chat.completion.chunk', 'model': 'fixture',
                     'choices': [{'index': 0, 'delta': data, 'finish_reason': finish}]}
            self.wfile.write(f'data: {json.dumps(chunk)}\n\n'.encode())
        self.wfile.write(b'data: [DONE]\n\n')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1', 0), Fixture) as server:
        agent = Path(tmp) / 'agent'
        agent.mkdir()
        provider = {'api': 'openai-completions', 'baseUrl': f'http://127.0.0.1:{server.server_port}/v1',
                    'apiKey': 'fixture', 'models': [{'id': 'fixture', 'name': 'fixture'}]}
        (agent / 'models.json').write_text(json.dumps({'providers': {'fixture': provider}}))
        env = dict(PATH=os.environ['PATH'], TMPDIR=str(tmp), HOME=str(tmp), RPI_CODING_AGENT_DIR=str(agent))
        threading.Thread(target=server.serve_forever, daemon=True).start()
        cmd = ['rpi', '--offline', '--mode', 'json', '-p', '--provider', 'fixture', '--model', 'fixture',
               '--no-context-files', '--no-skills', '--local-only', '--extension', str(Path(sys.argv[1]).resolve(strict=True)),
               'invoice-fixture 订单金额以分为单位。']
        result = subprocess.run(cmd, env=env, cwd=tmp, text=True, capture_output=True, timeout=70)
        server.shutdown()
        assert result.returncode == 0, result.stderr[-500:]
        assert len(server.results) == 2 and all('invoice-fixture' in s for s in server.results), server.results
        print(json.dumps(server.results, ensure_ascii=False))
