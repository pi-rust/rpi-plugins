"""Exercise packaged language servers across two client heartbeat intervals."""
import json
import os
from pathlib import Path
import queue
import shutil
import subprocess
import sys
import tempfile
import threading
import time

PLUGIN = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLUGIN))
from distribution import runtime_argument
from mac import remaining_children


def message(proc, **fields):
    raw = json.dumps({'jsonrpc':'2.0', **fields}).encode()
    proc.stdin.write(f'Content-Length: {len(raw)}\r\n\r\n'.encode()+raw)
    proc.stdin.flush()


def read_messages(stream, messages):
    while True:
        length = None
        while line := stream.readline(4096):
            if line == b'\r\n':
                break
            if line.lower().startswith(b'content-length:'):
                length = int(line.split(b':')[1])
        if not length or not 0 < length < 8 * 1024 * 1024:
            messages.put(None)
            return
        messages.put(json.loads(stream.read(length)))


def receive(proc, messages, accept):
    deadline = time.monotonic()+15
    while time.monotonic() < deadline:
        result = messages.get(timeout=deadline-time.monotonic())
        if result is None:
            raise RuntimeError('Language server exited before replying')
        if 'id' in result and 'method' in result:
            message(proc, id=result['id'], result=None)
        elif accept(result):
            return result
    raise TimeoutError('Missing language server reply')


def exercise(runtime, policy, name, language, filename, text):
    with tempfile.TemporaryDirectory() as tmp:
        root = Path(tmp).resolve()
        project = root/'project'
        project.mkdir()
        file = project/filename
        file.write_text(text)
        for tool in ('node',name):
            shutil.copyfile(runtime/'tools'/tool,root/tool)
            (root/tool).chmod(0o500)
        cmd = ['/usr/bin/sandbox-exec','-D',f'RUNTIME={runtime}','-D',f'PROFILE={root}',
               '-D',f'PROJECT={project}','-p',policy,str(root/name),'--stdio']
        env = {'HOME':str(root),'PATH':f'{root}:/usr/bin:/bin','TMPDIR':str(root),
               'WORKSPACE_LANGUAGE_ROOT':str(runtime/'tools/node_modules')}
        with subprocess.Popen(cmd, cwd=project, env=env, stdin=subprocess.PIPE, stdout=subprocess.PIPE,
                              stderr=subprocess.DEVNULL, start_new_session=True) as proc:
            messages = queue.Queue()
            threading.Thread(target=read_messages,args=(proc.stdout,messages),daemon=True).start()
            try:
                message(proc,id=1,method='initialize',params={'processId':os.getpid(), 'rootUri':project.as_uri(),
                    'capabilities':{'textDocument':{'publishDiagnostics':{}}}})
                assert 'result' in receive(proc,messages,lambda m:m.get('id')==1)
                message(proc,method='initialized',params={})
                try:
                    proc.wait(timeout=7)
                except subprocess.TimeoutExpired:
                    pass
                else:
                    raise RuntimeError(f'{name} exited while its direct parent was alive')
                message(proc,method='textDocument/didOpen',params={'textDocument':{
                    'uri':file.as_uri(),'languageId':language,'version':1,'text':text}})
                uri = file.as_uri()
                def diagnostics():
                    return receive(proc, messages, lambda m: m.get('method')=='textDocument/publishDiagnostics'
                                   and m['params']['uri']==uri)['params']
                def request(method, col, line=0):
                    message(proc, id=3, method='textDocument/'+method, params={
                        'textDocument':{'uri':uri}, 'position':{'line':line,'character':col}})
                    return receive(proc, messages, lambda m:m.get('id')==3)['result']
                def change(version, content):
                    message(proc, method='textDocument/didChange', params={
                        'textDocument':{'uri':uri, 'version':version}, 'contentChanges':[{'text':content}]})
                if language == 'html':
                    assert 'button' in str(request('hover', 2))
                    assert any(i['label']=='button' for i in request('completion', 1)['items'])
                    change(2, '<button>'+('界'*350000))
                    assert request('hover', 2) is None
                elif language == 'sql':
                    directive = '-- dialect: PostgreSQL\n'
                    assert diagnostics()['diagnostics'] == []
                    assert request('completion', 3) is None
                    change(2, directive+"SELECT '🦀' FROM ;")
                    issue, = diagnostics()['diagnostics']
                    assert issue['severity']==1 and issue['range']['start']=={'line':1,'character':17}
                    assert '🦀' not in issue['message']
                    change(3, directive+'SEL')
                    items = request('completion', 3, 1)['items']
                    assert any(i['label']=='SELECT' and i['textEdit']['range']['start']=={'line':1,'character':0} for i in items)
                    change(4, directive+'-- SEL')
                    assert request('completion', 6, 1) is None
                    change(5, directive+"SELECT 'SEL")
                    assert request('completion', 11, 1) is None
                    change(6, directive+'SEL '+('界'*90000))
                    assert request('completion', 3, 1) is None
                    change(7, directive+'SELECT 42;')
                    result = receive(proc, messages, lambda m:m.get('method')=='textDocument/publishDiagnostics'
                                     and m['params'].get('version')==7)
                    assert result['params']['diagnostics']==[]
                elif language in ('css','json'):
                    assert any(d['severity']==1 for d in diagnostics()['diagnostics'])
                    change(2, text+'!!')
                    change(3, 'p { color: blue; }' if language=='css' else '{"$schema":"https://example.invalid/a.json","x":1}')
                    result = diagnostics()
                    assert result['version']==3 and not result['diagnostics']
                    if language=='css':
                        assert 'color' in str(request('hover', 5)).lower()
                        assert any(i['label']=='color' for i in request('completion', 4)['items'])
                    change(4, text)
                    message(proc, method='textDocument/didClose', params={'textDocument':{'uri':uri}})
                    assert not diagnostics()['diagnostics']
                    assert request('hover', 2) is None
                else:
                    receive(proc,messages,lambda m:m.get('method')=='textDocument/publishDiagnostics' and
                            m['params']['uri']==uri and any(d.get('severity')==1 for d in m['params']['diagnostics']))
                message(proc,id=2,method='shutdown',params=None)
                receive(proc,messages,lambda m:m.get('id')==2)
                message(proc,method='exit',params=None)
                proc.wait(timeout=5)
                assert proc.returncode==0 and file.read_text()==text
                print(name,'verified two heartbeat intervals, language responses, clean shutdown and unchanged source')
            finally:
                if proc.poll() is None:
                    proc.kill()
                    proc.wait(timeout=5)
                def descendants():
                    lines=subprocess.check_output(['ps','-A','-o','comm='],text=True).splitlines()
                    return [s for s in lines if s.strip()==str(root/'node')]
                assert not remaining_children(descendants), 'Detached language process survived shutdown'


if __name__=='__main__':
    runtime=runtime_argument()
    host=Path(os.environ.get('RPI_WORK',PLUGIN.parents[2]/'rpi-work'))
    policy=(host/'apps/work-desktop/src/plugins/ui/provider/workspace.sb').read_text()
    exercise(runtime,policy,'workrpi-postgresql','sql','fixture.sql','SEL')
    exercise(runtime,policy,'vscode-html-language-server','html','fixture.html','<button>Fixture</button>')
    exercise(runtime,policy,'vscode-css-language-server','css','fixture.css','p { color: ; }')
    exercise(runtime,policy,'vscode-json-language-server','json','fixture.json','{"invalid": }')
    exercise(runtime,policy,'typescript-language-server','typescript','fixture.ts','const n: number = "bad";\n')
    exercise(runtime,policy,'pyright-langserver','python','fixture.py','n: int = "bad"\n')
