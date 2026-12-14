"""Run the compiled extension in rpi against a loopback-only model fixture."""
import json
import os
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import time
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer


PLAN = dict(action='run', goal='审查项目文档', parallel=2, mode='read', tasks=[
    dict(role='文档', task='核对安装步骤', deps=[]),
    dict(role='测试', task='核对验证命令', deps=[]),
    dict(role='汇总', task='合并两份报告', deps=[1, 2]),
])
started = threading.Barrier(2, timeout=8)
observed = []


class Fixture(BaseHTTPRequestHandler):
    def do_POST(self):
        req = json.loads(self.rfile.read(int(self.headers['Content-Length'])))
        message = req['messages'][-1]
        tools = [t['function']['name'] for t in req.get('tools', [])]
        finish = 'stop'
        if message['role'] == 'tool':
            observed.append(message['content'])
            delta = {'content': 'ok'}
        elif 'agent_flow' in tools:
            delta = {'tool_calls': [{'index': 0, 'id': 'call_flow', 'type': 'function',
                      'function': {'name': 'agent_flow', 'arguments': json.dumps(PLAN, ensure_ascii=False)}}]}
            finish = 'tool_calls'
        else:
            assert tools == ['read'], tools
            prompt = str(message['content'])
            if '合并两份报告' in prompt:
                assert '文档已核对' in prompt and '测试已核对' in prompt, prompt
                delta = {'content': '两份报告均已收齐'}
            else:
                # A serial scheduler will never reach the rendezvous.
                started.wait()
                time.sleep(0.25 if '安装步骤' in prompt else 0.55)
                delta = {'content': '文档已核对' if '安装步骤' in prompt else '测试已核对'}
        self.send_response(200)
        self.send_header('Content-Type', 'text/event-stream')
        self.end_headers()
        for data, reason in [({'role': 'assistant'}, None), (delta, None), ({}, finish)]:
            chunk = {'id': 'local', 'object': 'chat.completion.chunk', 'model': 'fixture',
                     'choices': [{'index': 0, 'delta': data, 'finish_reason': reason}]}
            self.wfile.write(f'data: {json.dumps(chunk)}\n\n'.encode())
        self.wfile.write(b'data: [DONE]\n\n')


def main(library):
    with ThreadingHTTPServer(('127.0.0.1', 0), Fixture) as server, tempfile.TemporaryDirectory() as tmp:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        provider = {'api': 'openai-completions', 'baseUrl': f'http://127.0.0.1:{server.server_port}/v1',
                    'apiKey': 'fixture', 'models': [{'id': 'fixture', 'name': 'fixture'}]}
        agent = Path(tmp) / 'agent'
        agent.mkdir()
        (agent / 'models.json').write_text(json.dumps({'providers': {'fixture': provider}}))
        env = dict(os.environ, RPI_CODING_AGENT_DIR=str(agent))
        cmd = ['rpi', '--mode', 'json', '-p', '--provider', 'fixture', '--model', 'fixture',
               '--no-session', '--no-context-files', '--no-skills', '--local-only',
               '--extension', str(Path(library).resolve(strict=True)), 'run fixture']
        result = subprocess.run(cmd, env=env, cwd=tmp, text=True, capture_output=True, timeout=35)
        server.shutdown()
        if result.returncode or not observed:
            raise RuntimeError(result.stderr[-800:] + result.stdout[-1200:])
        assert '执行中' in result.stdout and '成功 1/3' in result.stdout, result.stdout[-1000:]
        assert len(observed) == 1 and observed[0].startswith('FLOW/1 '), observed
        rows = json.loads(observed[0].splitlines()[0][7:])['rows']
        assert [r['state'] for r in rows] == ['done'] * 3, rows
        assert rows[1]['start'] < rows[0]['end'] <= rows[1]['end'] <= rows[2]['start'], rows
        print(observed[0])


if __name__ == '__main__':
    main(sys.argv[1])
