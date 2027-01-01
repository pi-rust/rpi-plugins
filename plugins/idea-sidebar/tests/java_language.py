"""Run the pinned Java stdio entrypoint under the real workspace policy with no installed JDK."""
from pathlib import Path
import os
import queue
import shutil
import subprocess
import sys
import tempfile
import threading

from lsp_watchdog import message, read_messages, receive
from mac import PLUGINS
from java_tools import stage_analyzer


def exercise(assets, root, gradle):
    runtime, project, profile = (root / name for name in ('runtime', 'project', 'profile'))
    tools = runtime/'tools'
    tools.mkdir(parents=True)
    stage_analyzer(tools, assets)
    assert not (tools/'java/bin').exists()
    for name in ('gradlew','mvnw'):
        wrapper = project/name
        project.mkdir(exist_ok=True)
        wrapper.write_text('#!/bin/sh\ntouch unexpected-build\nexit 1\n')
        wrapper.chmod(0o700)
    if gradle:
        (project/'build.gradle').write_text("plugins { id 'java' }\n")
    else:
        (project/'pom.xml').write_text('<project><modelVersion>4.0.0</modelVersion><groupId>fixture</groupId>'
                                      '<artifactId>example</artifactId><version>1</version></project>')
    file = project/'src/main/java/Main.java'
    file.parent.mkdir(parents=True)
    source = 'class Main { static boolean amount = "hello".length(); }\n'
    file.write_text(source)
    binary = profile/'workspace-bin/java-analyzer'
    binary.parent.mkdir(parents=True)
    shutil.copyfile(tools/'java-analyzer',binary)
    binary.chmod(0o500)
    policy=PLUGINS/'ui/provider/workspace.sb'
    cmd=['/usr/bin/sandbox-exec','-D',f'RUNTIME={runtime}','-D',f'PROFILE={profile}',
         '-D',f'PROJECT={project}','-f',policy,binary]
    env={'HOME':str(profile),'PATH':'/usr/bin:/bin','TMPDIR':str(profile), 'LANG':'en_US.UTF-8',
         'WORKSPACE_LANGUAGE_ROOT':str(tools/'node_modules')}
    with subprocess.Popen(cmd,cwd=project,env=env,stdin=subprocess.PIPE,stdout=subprocess.PIPE,
                          stderr=subprocess.DEVNULL,start_new_session=True) as proc:
        messages=queue.Queue()
        threading.Thread(target=read_messages,args=(proc.stdout,messages),daemon=True).start()
        try:
            uri=file.as_uri()
            options={'downloadSources':False,'newFileTemplate':False,'gradle':{'enabled':False},'maven':{'useCli':False}}
            message(proc,id=1,method='initialize',params={'processId':os.getpid(),'rootUri':project.as_uri(),
                    'capabilities':{'textDocument':{'publishDiagnostics':{}}},'initializationOptions':options})
            assert 'result' in receive(proc,messages,lambda m:m.get('id')==1)
            message(proc,method='initialized',params={})
            message(proc,method='textDocument/didOpen',params={'textDocument':{
                    'uri':uri,'languageId':'java','version':1,'text':source}})
            def published(m):
                return m.get('method')=='textDocument/publishDiagnostics' and m['params']['uri']==uri
            result=receive(proc,messages,lambda m:published(m) and any(
                issue.get('severity')==1 and 'boolean' in issue['message'] and 'int' in issue['message']
                for issue in m['params']['diagnostics']))
            assert result['params']['diagnostics'][0]['range']['start']['line']==0
            message(proc,method='textDocument/didChange',params={'textDocument':{'uri':uri,'version':2},
                    'contentChanges':[{'text':source.replace('boolean','int')}]})
            receive(proc,messages,lambda m:published(m) and not m['params']['diagnostics'])
            message(proc,id=2,method='shutdown',params=None)
            receive(proc,messages,lambda m:m.get('id')==2)
            message(proc,method='exit',params=None)
            assert proc.wait(timeout=6)==0
        finally:
            if proc.poll() is None:
                proc.kill()
                proc.wait(timeout=5)
    assert file.read_text()==source and not (project/'unexpected-build').exists()
    assert not list(project.rglob('*.class'))
    print('Gradle' if gradle else 'Maven','fixture verified offline Java core classes, type errors, correction and exit')


if __name__=='__main__':
    for gradle in (False, True):
        with tempfile.TemporaryDirectory() as tmp:
            exercise(Path(sys.argv[1]).resolve(strict=True),Path(tmp).resolve(),gradle)
