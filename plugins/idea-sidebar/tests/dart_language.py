"""Check the packaged Dart launch command with a local LSP client and no package fetch."""
import os
from pathlib import Path
import queue
import shutil
import subprocess
import sys
import tempfile
import threading

from lsp_watchdog import message, read_messages, receive
from mac import PLUGINS
from dart_tools import stage_dart


def exercise(archive, root):
    tools, profile, project = (root/name for name in ('tools', 'profile', 'project'))
    for folder in (tools, profile, project):
        folder.mkdir(mode=0o700)
    stage_dart(tools, archive)
    launcher = profile/'workspace-bin/workrpi-dart'
    launcher.parent.mkdir()
    shutil.copyfile(tools/launcher.name, launcher)
    launcher.chmod(0o500)
    file = project/'main.dart'
    uri = file.as_uri()
    source = "void main() { int n = 'bad'; print(n); }\n"
    file.write_text(source)
    spec = project/'pubspec.yaml'
    spec.write_text('name: fixture\nenvironment:\n  sdk: ^3.14.0\n')
    command = ['/usr/bin/sandbox-exec', '-D', f'RUNTIME={tools}', '-D', f'PROFILE={profile}',
               '-D', f'PROJECT={project}', '-f', PLUGINS/'ui/provider/workspace.sb', launcher,
               'language-server', '--protocol=lsp']
    env = {'HOME':str(profile), 'TMPDIR':str(profile), 'PATH':'/usr/bin:/bin', 'LANG':'en_US.UTF-8',
           'WORKSPACE_LANGUAGE_ROOT':str(tools/'node_modules')}
    with subprocess.Popen(command, cwd=project, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL, start_new_session=True) as proc:
        messages = queue.Queue()
        threading.Thread(target=read_messages, args=(proc.stdout, messages), daemon=True).start()
        try:
            def published(m):
                return m.get('method') == 'textDocument/publishDiagnostics' and m['params']['uri'] == uri

            message(proc, id=1, method='initialize', params={'processId':os.getpid(), 'rootUri':project.as_uri(),
                    'capabilities':{'textDocument':{'publishDiagnostics':{}}}})
            init = receive(proc, messages, lambda m:m.get('id') == 1)['result']
            assert init['serverInfo'] == {'name':'Dart SDK LSP Analysis Server', 'version':'3.14.5'}
            message(proc, method='initialized', params={})
            message(proc, method='textDocument/didOpen', params={'textDocument':{
                'uri':uri, 'languageId':'dart', 'version':1, 'text':source}})
            issue = receive(proc, messages, lambda m:published(m) and m['params']['diagnostics'])
            error, = issue['params']['diagnostics']
            assert error['code'] == 'invalid_assignment' and error['severity'] == 1 and error['source'] == 'dart'
            assert error['range']['start'] == {'line':0, 'character':22}
            message(proc, method='textDocument/didChange', params={'textDocument':{'uri':uri,'version':2},
                    'contentChanges':[{'text':source.replace("'bad'", '7')}]})
            receive(proc, messages, lambda m:published(m) and not m['params']['diagnostics'])
            message(proc, id=2, method='shutdown', params=None)
            receive(proc, messages, lambda m:m.get('id') == 2)
            message(proc, method='exit', params=None)
            proc.stdin.close()
            assert proc.wait(timeout=5) == 0
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)
    assert set(project.iterdir()) == {file, spec} and file.read_text() == source
    print('Dart analysis server verified invalid assignment, correction, exit and unchanged project')


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as folder:
        exercise(Path(sys.argv[1]), Path(folder).resolve())
