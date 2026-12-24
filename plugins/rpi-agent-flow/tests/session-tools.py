"""Drive the native extension through the scoped RPC, using only loopback models."""
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import threading
import uuid
from http.server import ThreadingHTTPServer
from host import Fixture, PLAN


def test(cli, library):
    with ThreadingHTTPServer(('127.0.0.1', 0), Fixture) as server, tempfile.TemporaryDirectory() as tmp:
        threading.Thread(target=server.serve_forever, daemon=True).start()
        agent = Path(tmp) / 'agent'
        agent.mkdir()
        provider = {'api': 'openai-completions', 'baseUrl': f'http://127.0.0.1:{server.server_port}/v1',
                    'apiKey': 'fixture', 'models': [{'id': 'fixture', 'name': 'fixture'}]}
        (agent / 'models.json').write_text(json.dumps({'providers': {'fixture': provider}}))
        cmd = [str(cli), '--mode', 'rpc', '--provider', 'fixture', '--model', 'fixture', '--offline',
               '--no-session', '--no-context-files', '--no-skills', '--local-only', '--extension', str(library)]
        env = dict(HOME=tmp, TMPDIR=tmp, RPI_CODING_AGENT_DIR=str(agent), PATH='/usr/bin:/bin')
        proc = subprocess.Popen(cmd, env=env, cwd=tmp, text=True, stdin=subprocess.PIPE, stdout=subprocess.PIPE)
        timeout = threading.Timer(45, proc.kill)
        timeout.start()
        try:
            def receive(event, ident=None):
                for line in proc.stdout:
                    response = json.loads(line)
                    if response.get('type') == event and response.get('id') == ident:
                        return response
                raise RuntimeError('runtime exited')

            def send(ident, command, **kwargs):
                proc.stdin.write(json.dumps(dict(type=command, id=ident, **kwargs)) + '\n')
                proc.stdin.flush()
                result = receive('response', ident)
                assert result['success'], result
                return result['data']

            assert receive('ready')['sessionToolsVersion'] == 1
            catalog = send(1, 'list_session_tools', names=['agent_flow'])
            assert not catalog['truncated'] and len(catalog['tools']) == 1, catalog
            tool = catalog['tools'][0]
            assert tool['name'] == 'agent_flow'
            for index, action in enumerate(['plan', 'run'], 2):
                call_id = str(uuid.uuid4())
                plan = dict(PLAN, action=action)
                result = send(index, 'call_session_tool', callId=call_id, name='agent_flow',
                              schemaId=tool['schemaId'], arguments=plan)
                assert result['callId'] == call_id and not result['isError'] and not result['truncated'], result
                assert result['text'].startswith('FLOW/1 '), result
                header = json.loads(result['text'].splitlines()[0][7:])
                assert header['plan'] == plan
                assert [row['state'] for row in header['rows']] == ([] if action == 'plan' else ['done'] * 3), header
                print('agent_flow', action, 'passed')
        finally:
            timeout.cancel()
            proc.stdin.close()
            try:
                proc.wait(timeout=4)
            except subprocess.TimeoutExpired:
                proc.kill()
                proc.wait()
            server.shutdown()


if __name__ == '__main__':
    test(*(Path(s).resolve(strict=True) for s in sys.argv[1:]))
