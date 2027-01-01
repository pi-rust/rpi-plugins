"""Offline checks of the Kotlin fallback with the real macOS sandbox and no JVM."""
from pathlib import Path
import os
import queue
import subprocess
import sys
import tempfile
import threading

from lsp_watchdog import message, read_messages, receive
from mac import PLUGINS
from build_runtime import stage_kotlin


def exercise(archive, root):
    tools, profile, project = (root/name for name in ('runtime', 'profile', 'project'))
    for path in (tools, profile, project):
        path.mkdir(mode=0o700)
    stage_kotlin(tools, archive)
    binary = tools/'kmp-lsp'
    binary.chmod(0o500)
    command = ['/usr/bin/sandbox-exec', '-D', f'RUNTIME={tools}', '-D', f'PROFILE={profile}',
               '-D', f'PROJECT={project}', '-f', PLUGINS/'ui/provider/workspace.sb', binary]
    env = {'HOME':str(profile), 'PATH':'/usr/bin:/bin', 'TMPDIR':str(profile), 'LANG':'en_US.UTF-8'}
    file = project/'Main.kt'
    uri = file.as_uri()
    text = 'fun main() { val n = }\n'
    file.write_text(text)
    with subprocess.Popen(command, env=env, cwd=project, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, start_new_session=True) as proc:
        messages = queue.Queue()
        threading.Thread(target=read_messages, args=(proc.stdout, messages), daemon=True).start()
        try:
            def published(m):
                return m.get('method') == 'textDocument/publishDiagnostics' and m['params']['uri'] == uri

            message(proc, id=1, method='initialize', params={'processId':os.getpid(), 'rootUri':project.as_uri(),
                    'capabilities':{'textDocument':{'publishDiagnostics':{}}}})
            init = receive(proc, messages, lambda m:m.get('id') == 1)['result']
            assert init['serverInfo'] == {'name':'kmp-lsp', 'version':'0.28.2'}
            message(proc, method='initialized', params={})
            message(proc, method='textDocument/didOpen', params={'textDocument':{
                'uri':uri, 'languageId':'kotlin', 'version':1, 'text':text}})
            issue = receive(proc, messages, lambda m:published(m) and m['params']['diagnostics'])
            error, = issue['params']['diagnostics']
            assert error['severity'] == 1 and error['source'] == 'kmp-lsp'
            assert error['range']['start'] == {'line':0, 'character':19}
            fixed = 'fun main() { val n = 1 }'
            message(proc, method='textDocument/didChange', params={'textDocument':{'uri':uri,'version':2},
                    'contentChanges':[{'text':fixed+'\n'}]})
            # A duplicated diagnostic from didOpen may still be in flight.
            receive(proc, messages, lambda m:published(m) and not m['params']['diagnostics'])
            message(proc, id=2, method='textDocument/documentSymbol', params={'textDocument':{'uri':uri}})
            symbols = receive(proc, messages, lambda m:m.get('id') == 2)['result']
            assert sorted((s['name'], s['kind']) for s in symbols) == [('main',12),('n',7)]
            main = next(s for s in symbols if s['name']=='main')
            assert main['range']['end'] == {'line':0, 'character':len(fixed)}
            message(proc, id=3, method='shutdown', params=None)
            receive(proc, messages, lambda m:m.get('id') == 3)
            message(proc, method='exit', params=None)
            proc.stdin.close()
            assert proc.wait(timeout=5) == 0
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)
    assert list(project.iterdir()) == [file] and file.read_text() == text
    print('Verified Kotlin syntax diagnostics, corrected document symbols, shutdown and unchanged project')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as tmp:
        exercise(Path(sys.argv[1]), Path(tmp).resolve())
