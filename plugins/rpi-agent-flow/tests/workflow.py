"""Run a panel-exported template with the real workflow and agent_flow extensions.

Arguments: rpi-extension checkout, rpi executable, workflow dylib, agent_flow
library and JSON template produced by tests/workflow.cjs. No global install.
"""
from http.server import ThreadingHTTPServer
import json
import os
from pathlib import Path
import runpy
import sys
import tempfile
import threading


def smoke(checkout, rpi, workflow, flow, path):
    fixture = runpy.run_path(str(checkout / 'packages/rpi-workflow/tests/native_workflow_smoke.py'))
    call = fixture['workflow']
    template = json.loads(path.read_text())
    step, = template['definition']['steps']
    assert step['tool'] == 'agent_flow' and step['arguments']['action'] == 'plan'
    with tempfile.TemporaryDirectory() as tmp, ThreadingHTTPServer(('127.0.0.1', 0), fixture['Model']) as server:
        root = Path(tmp)
        agent = root / 'agent'
        agent.mkdir()
        provider = {'api': 'openai-completions', 'baseUrl': f'http://127.0.0.1:{server.server_port}/v1',
                    'apiKey': 'fixture', 'models': [{'id': 'fixture', 'name': 'fixture'}]}
        (agent / 'models.json').write_text(json.dumps({'providers': {'fixture': provider}}))
        (agent / 'settings.json').write_text(json.dumps({'defaultProvider': 'fixture', 'defaultModel': 'fixture'}))
        env = dict(PATH=os.environ['PATH'], HOME=tmp, TMPDIR=tmp, RPI_OFFLINE='1', RPI_CODING_AGENT_DIR=str(agent))
        command = [str(rpi), '--mode', 'rpc', '--offline', '--local-only', '--extension', str(workflow),
                   '--extension', str(flow), '--session-dir', str(root / 'sessions'), '--no-builtin-tools',
                   '--no-skills', '--no-context-files', '--no-prompt-templates', '--approve']
        threading.Thread(target=server.serve_forever, daemon=True).start()
        rpc = fixture['Rpc'](command, env, root)
        try:
            name = 'review-demo'
            created = call(rpc, action='create', id=name, template=template)
            assert created['definition'] == template['definition'] and created['revision'] == 1
            assert not call(rpc, action='check', id=name, revision=1, input={})['healthy']
            args = dict(id=name, revision=1, input={'goal': 'Review checkout boundary cases'})
            assert call(rpc, action='check', **args)['healthy']
            run = call(rpc, action='run', timeoutMs=120000, **args)
            assert run['status'] == 'completed' and run['completedSteps'] == ['preview'], run
            status = call(rpc, action='status', id=name)
            assert status['runId'] == run['runId'] and status['revision'] == 1
            print('PASS: exported workflow v1 created, checked, previewed with agent_flow and status confirmed')
        finally:
            rpc.close()
            server.shutdown()


if __name__ == '__main__':
    smoke(*(Path(x).resolve(strict=True) for x in sys.argv[1:]))
