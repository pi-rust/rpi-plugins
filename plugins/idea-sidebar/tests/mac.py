"""Run the actual macOS WebView with a packaged service and an isolated project."""
import json
import os
from pathlib import Path
import selectors
import signal
import subprocess
import sys
import tarfile
import tempfile
import time
from http.client import HTTPConnection

BASE = Path(__file__).resolve().parent
REPO = BASE.parents[2]
HOST = Path(os.environ.get('RPI_WORK', REPO.parent / 'rpi-work')).resolve()
PLUGINS = HOST / 'apps/work-desktop/src/plugins'
sys.path.insert(0, str(BASE.parent))
from runtime import install


def remaining_children(scan, clock=time.monotonic, sleep=time.sleep):
    # A just-forked process can enter the private bin directory after the
    # first empty scan. Require quiet across two 500 ms watchdog intervals.
    deadline = clock() + 7
    quiet = None
    while True:
        current = scan()
        now = clock()
        if current:
            quiet = None
        elif quiet is None:
            quiet = now
        if now >= deadline or (quiet is not None and now - quiet >= 1):
            return current
        sleep(min(0.2, deadline - now))


def smoke(bundle, tmp):
    archive, = bundle.glob('*-local.tar')
    with tarfile.open(archive) as tar:
        grants = json.load(tar.extractfile('panels/component.json'))['actions']
        assert len(grants)==9 and all(a['localOnly'] is True for a in grants.values())
        assert {a['capability'] for a in grants.values()} == {'desktop.workspace.context', 'desktop.workspace.follow', 'desktop.workspace.launch', 'desktop.workspace.review', 'desktop.workspace.recovery', 'desktop.workspace.terminal',
            'desktop.insertDraft', 'desktop.storage.get', 'desktop.storage.set'}
        spec = json.loads(tar.extractfile('panels/main.html').read().decode().split('>', 1)[1].split('<', 1)[0])
    assert spec['separateWindow'] is True and spec['idleSuspend'] is True
    assert spec['sha256'] == (bundle / 'runtime.sha256').read_text().strip()
    project = tmp / 'checkout-demo'
    profile = tmp / 'profile'
    project.mkdir()
    profile.mkdir()
    env = dict(PATH='/usr/bin:/bin', HOME=str(profile), TMPDIR=str(profile), LANG='en_US.UTF-8')
    if '--large' in sys.argv[2:]:
        for group in range(100):
            folder = project / 'sample' / str(group)
            folder.mkdir(parents=True)
            for number in range(100):
                (folder / f'module-{number}.ts').write_text(f'export const value{number} = {group};\n')
        print('Fixture includes 10,000 additional TypeScript files', flush=True)
    source = project / 'prices.ts'
    source.write_text('''export const price = 120;
export const total = price * 2;

export function checkout(quantity: number) {
  const subtotal = price * quantity;
  return subtotal;
}
''')
    (project / 'check.ts').write_text('export const amount: number = "invalid";\n')
    (project / 'check.py').write_text('unit_price: int = "invalid"\n')
    (project / 'demo.c').write_text('int main(void) { return missing_name; }\n')
    (project / 'compile_flags.txt').write_text('-std=c17\n')
    (project / 'README.md').write_text('# Checkout demo\n')
    (project / 'tests').mkdir()
    (project / 'tests/prices.test.ts').write_text('import { checkout } from "../prices";\n')
    for args in [['init', '-q'], ['add', 'prices.ts', 'README.md', 'tests'], ['commit', '-qm', 'initial']]:
        subprocess.run(['git', '-c', 'user.name=Fixture', '-c', 'user.email=fixture@example.invalid',
                        '-c', 'core.hooksPath=/dev/null', *args], env=env, cwd=project, check=True)
    two_services = '--two-services' in sys.argv[2:]
    if two_services:
        assert set(sys.argv[2:]) <= {'--web','--two-services','--worktree'}
    worktree = '--worktree' in sys.argv[2:]
    primary = project
    if worktree:
        assert two_services or ('--web' in sys.argv[2:] and not {'--restart', '--review', '--drafts', '--conflicts'}.intersection(sys.argv[2:]))
        project = tmp / 'linked checkout'
        subprocess.run(['git', '-c', 'core.hooksPath=/dev/null', 'worktree', 'add', '--quiet', '--detach',
                        str(project), 'HEAD'], cwd=primary, env=env, check=True)
        assert (project / '.git').is_file()
        source.write_text('export const primaryOnly = 9;\n')
        source = project / 'prices.ts'
    source.write_text(source.read_text().replace('return subtotal;', 'const discount = quantity >= 2 ? 10 : 0;\n  return subtotal - discount;'))
    before = source.read_text()
    debugger = {'WORKSPACE_DRAFTS':'1' if '--drafts' in sys.argv[2:] else '0', 'WORKSPACE_REVIEW':'1' if '--review' in sys.argv[2:] else '0'}
    debugger['WORKSPACE_TREE_FIXTURE'] = str(primary) if worktree else ''
    if '--ts-memory' in sys.argv[2:]:
        assert set(sys.argv[2:])=={'--web','--ts-memory','--restart'}
        debugger['WORKSPACE_TS_MEMORY']='1'
    if '--drafts' in sys.argv[2:]:
        assert '--web' in sys.argv[2:] and not {'--restart','--conflicts','--review'}.intersection(sys.argv[2:])
        (project / 'failures.xml').write_text('''<testsuite name="example" tests="1" failures="1">
          <testcase name="discount_check" classname="Cart" file="prices.ts" line="6">
            <failure message="expected 10">at checkout (prices.ts:6)</failure>
          </testcase><system-out>unrelated suite output</system-out></testsuite>''')
    if '--review' in sys.argv[2:]:
        assert '--web' in sys.argv[2:] and not {'--restart','--conflicts'}.intersection(sys.argv[2:])
        (project/'empty.txt').touch(exist_ok=False)
    if '--conflicts' in sys.argv[2:]:
        assert '--web' in sys.argv[2:] and '--restart' not in sys.argv[2:]
        (project / 'conflict.txt').write_text('original text\n')
        debugger['WORKSPACE_CONFLICT_FIXTURE'] = str(project / 'conflict.txt')
        debugger['WORKSPACE_MERGE'] = '1' if '--merge' in sys.argv[2:] else '0'
        debugger['WORKSPACE_SAME_STAMP'] = '1' if '--same-stamp' in sys.argv[2:] else '0'
        if '--late-write' in sys.argv[2:]:
            assert set(sys.argv[2:]) <= {'--web','--conflicts','--late-write','--blur','--save-copy'}
            debugger['WORKSPACE_LATE_WRITE'] = 'auto' if '--blur' in sys.argv[2:] else 'manual'
        removals = {'--deleted', '--moved'}.intersection(sys.argv[2:])
        if '--save-copy' in sys.argv[2:]:
            assert removals or '--late-write' in sys.argv[2:]
            debugger['WORKSPACE_SAVE_COPY'] = '1'
        if removals:
            assert len(removals)==1 and not {'--merge','--same-stamp'}.intersection(sys.argv[2:])
            debugger['WORKSPACE_REMOVAL'] = removals.pop()[2:]
            debugger['WORKSPACE_REMOVAL_AUTO'] = '1' if '--blur' in sys.argv[2:] else '0'
    if '--large-text' in sys.argv[2:]:
        assert '--web' in sys.argv[2:] and '--restart' not in sys.argv[2:]
        trim_fixture = '--trim-fixture' in sys.argv[2:]
        first_line = b'START OF LARGE DOCUMENT'.ljust(127, b' ' if trim_fixture else b'.')
        large_text = (first_line+b'\n' +
                      (b'fixed-width text fixture'.ljust(127)+b'\n')*(49152-2) +
                      b'END OF LARGE DOCUMENT'.ljust(127)+b'\n')
        assert len(large_text) == 6*1024*1024
        (project/'large-text.txt').write_bytes(large_text)
        debugger['WORKSPACE_LARGE_TEXT']='1'
        if '--last-page-conflict' in sys.argv[2:]:
            assert not trim_fixture
            debugger['WORKSPACE_LAST_PAGE_CONFLICT']=str(project/'large-text.txt')
            debugger['WORKSPACE_AUTOSAVE_CONFLICT']='1' if '--blur' in sys.argv[2:] else '0'
    if '--rust-src' in sys.argv[2:]:
        assert not {'--rust','--flutter-assets','--dart','--java','--go','--kotlin','--web-languages'}.intersection(sys.argv[2:])
    if '--flutter-assets' in sys.argv[2:]:
        assert '--web' in sys.argv[2:] and not {'--restart','--go','--rust','--kotlin','--java','--dart'}.intersection(sys.argv[2:])
        import flutter_fixture
        packages = flutter_fixture.prepare(project, Path(sys.argv[sys.argv.index('--flutter-assets')+1]))
        debugger['WORKSPACE_FLUTTER']='1'
    if '--dart' in sys.argv[2:]:
        assert '--web' in sys.argv[2:] and not {'--restart','--go','--rust','--kotlin','--java'}.intersection(sys.argv[2:])
        pubspec = 'name: fixture\nenvironment:\n  sdk: ^3.14.0\n'
        (project/'pubspec.yaml').write_text(pubspec)
        (project/'main.dart').write_text("void main() { int n = 'bad'; print(n); }\n")
        debugger['WORKSPACE_DART']='1'
    if '--kotlin' in sys.argv[2:]:
        assert '--web' in sys.argv[2:] and not {'--restart','--go','--java','--rust'}.intersection(sys.argv[2:])
        (project/'Main.kt').write_text('fun main() { val n = }\n')
        debugger['WORKSPACE_KOTLIN']='1'
    if '--java' in sys.argv[2:]:
        assert '--web' in sys.argv[2:] and not {'--restart','--go','--rust'}.intersection(sys.argv[2:])
        (project/'src').mkdir(exist_ok=True)
        java_config = '[[module]]\nname="example"\nsources=["src"]\nlanguage_level=21\n'
        (project/'java-analyzer.toml').write_text(java_config)
        (project/'src/Main.java').write_text('class Main { static boolean amount = "hello".length(); }\n')
        debugger['WORKSPACE_JAVA']='1'
    if '--go' in sys.argv[2:]:
        assert '--web' in sys.argv[2:] and '--restart' not in sys.argv[2:]
        module = 'module example.invalid/fixture\n\ngo 1.27.0\n'
        (project/'go.mod').write_text(module)
        (project/'main.go').write_text('package main\nimport "fmt"\nfunc main() { var amount int = "bad"; fmt.Println(amount) }\n')
        debugger['WORKSPACE_GO']='1'
    if '--rust' in sys.argv[2:] or '--rust-src' in sys.argv[2:]:
        assert '--web' in sys.argv[2:] and '--restart' not in sys.argv[2:]
        model = {'crates':[{'root_module':'main.rs', 'display_name':'example',
            'edition':'2021', 'deps':[], 'cfg':[]}]}
        if '--rust-src' in sys.argv[2:]:
            import rust_fixture
            model['sysroot_src']=rust_fixture.prepare(project, Path(sys.argv[sys.argv.index('--rust-src')+1]))
            rust_source='fn main() { let amount: u32 = String::from("sample").len(); let _ = amount; }\n'
            rust_fixed=rust_source.replace('u32', 'usize')
            debugger['WORKSPACE_RUST_STD']='1'
        else:
            rust_source='fn main() { let amount: i32 = true; let _ = amount; }\n'
            rust_fixed=rust_source.replace('true', '7')
            debugger['WORKSPACE_RUST']='1'
        rust_project=json.dumps(model)
        (project/'rust-project.json').write_text(rust_project)
        (project/'main.rs').write_text(rust_source)
    if '--web-languages' in sys.argv[2:]:
        assert '--web' in sys.argv[2:] and '--restart' not in sys.argv[2:]
        (project/'fixture.html').write_text('<button>Fixture</button>\n')
        (project/'fixture.css').write_text('p { color: ; }\n')
        (project/'fixture.json').write_text('{"invalid": }\n')
        (project/'fixture.pgsql').write_text('SELECT * FROM ;\n')
        debugger['WORKSPACE_WEB_LANGUAGES']='1'
    if '--pages' in sys.argv[2:]:
        assert '--web' in sys.argv[2:]
        paging=project/'paging.bin'
        with paging.open('xb') as stream:
            stream.write(b'PAGING START')
            stream.seek(64*1024*1024-10)
            stream.write(b'PAGING END')
        debugger['WORKSPACE_PAGES']=str(paging)
        if '--refresh' in sys.argv[2:]:
            debugger['WORKSPACE_PAGE_REFRESH']='1'
    if '--cache' in sys.argv[2:]:
        assert '--web' in sys.argv[2:]
        debugger['WORKSPACE_CACHE']='1'
    if '--split' in sys.argv[2:]:
        assert {'--web','--restart'}.issubset(sys.argv[2:])
        debugger['WORKSPACE_SPLIT']='1'
    if '--display' in sys.argv[2:]:
        assert {'--web','--restart'}.issubset(sys.argv[2:])
        debugger['WORKSPACE_DISPLAY']='1'
    if '--recovery' in sys.argv[2:]:
        assert {'--web','--restart'}.issubset(sys.argv[2:])
        assert not {'--missing','--merge'}.issubset(sys.argv[2:])
        debugger['WORKSPACE_RECOVERY']='missing' if '--missing' in sys.argv[2:] else 'merge' if '--merge' in sys.argv[2:] else 'copy'
        (project/'recover.txt').write_text('original text\n')
        if '--multi' in sys.argv[2:]:
            debugger['WORKSPACE_MULTI_RECOVERY']='1'
            for i in range(1,4):
                (project/f'copy{i}.txt').write_text(f'original file {i}\n')
    if '--debug' in sys.argv[2:]:
        program = project / 'counter'
        subprocess.run(['clang','-g','-x','c','-','-o',program],input=b'int main(void){int i=1; return i-1;}',check=True)
        debugger['WORKSPACE_TEST_PROGRAM'] = str(program)
    binary = tmp / 'verify'
    subprocess.run(['clang', '-fobjc-arc', '-framework', 'AppKit', '-framework', 'WebKit',
                    '-I', PLUGINS, BASE / 'native.m', '-o', binary], check=True)
    staged = time.monotonic()
    runtime = install(bundle / 'runtime', spec['sha256'], tmp / 'config')
    print(f'Runtime staged and verified in {time.monotonic()-staged:.2f}s', flush=True)
    # Match the desktop's private stage, which makes only the provider entry executable.
    for tool in (runtime / 'tools').iterdir():
        if tool.is_file():
            tool.chmod(0o400)
    web = runtime / 'web'
    policy = PLUGINS / 'ui/provider/workspace.sb'
    sandbox = ['/usr/bin/sandbox-exec', '-D', f'RUNTIME={runtime}', '-D', f'PROFILE={profile}',
               '-D', f'PROJECT={project}', '-p', policy.read_text()]
    outside = tmp / 'outside'
    outside.write_text('fixture')
    (project / '.env').write_text('fixture')
    (project / 'link').symlink_to(outside)
    for path, allowed in [(source, True), (outside, False), (project / '.env', False), (project / 'link', False)]:
        probe = subprocess.run([*sandbox, '/bin/cat', path], cwd=project, env=env, capture_output=True)
        assert (probe.returncode == 0) == allowed, path.name
    if worktree:
        for forbidden in [primary / 'prices.ts', primary / '.git/HEAD']:
            probe = subprocess.run([*sandbox, '/bin/cat', forbidden], cwd=project, env=env, capture_output=True)
            assert probe.returncode != 0
    (project / '.env').unlink()
    (project / 'link').unlink()

    def processes(profile):
        # Match this exact disposable profile only. Never capture command arguments.
        prefix = str(profile / 'workspace-bin') + '/'
        listing = subprocess.check_output(['ps', '-A', '-o', 'pid=,comm='], text=True)
        return {int(pid): executable for row in listing.splitlines()
                if len(parts := row.split(None, 1)) == 2
                for pid, executable in [parts] if executable.startswith(prefix)}

    def verify_shutdown(profile):
        leftover = remaining_children(lambda: processes(profile))
        if leftover:
            for pid, executable in leftover.items():
                status = subprocess.run(['ps', '-p', str(pid), '-o', 'ppid=,stat=,etime='], capture_output=True, text=True)
                print('Shutdown timeout', Path(executable).name, status.stdout.strip(), flush=True)
                if processes(profile).get(pid) == executable:
                    os.kill(pid, signal.SIGKILL)
            raise AssertionError(f'{len(leftover)} workspace processes survived shutdown')
        print('Workspace stopped without residual service processes', flush=True)

    if two_services:
        for checkout in {project, primary}:
            with (checkout/'shared.txt').open('x') as f:
                f.write('original text\n')

    def run(profile, prior=None, *, project=project, peer=None):
        sandbox = ['/usr/bin/sandbox-exec', '-D', f'RUNTIME={runtime}', '-D', f'PROFILE={profile}',
                   '-D', f'PROJECT={project}', '-p', policy.read_text()]
        mapping = {'{project}': project, '{web}': web, '{profile}': profile}
        assert 'tokenEnv' not in spec
        sandbox[-1] += '\n' + (policy.parent / 'terminal.sb').read_text()
        port = None
        started = time.monotonic()
        with subprocess.Popen([*sandbox, runtime / 'server', *(mapping.get(a, a) for a in spec['arguments'])],
                              cwd=project, env={**env, 'HOME':str(profile), 'TMPDIR':str(profile)}, start_new_session=True,
                              stdin=subprocess.DEVNULL, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE, bufsize=0) as proc:
            try:
                deadline = time.monotonic() + 20
                with selectors.DefaultSelector() as sel:
                    sel.register(proc.stderr, selectors.EVENT_READ)
                    while time.monotonic() < deadline and sel.select(deadline-time.monotonic()):
                        line = proc.stderr.readline(4096).decode(errors='replace')
                        if not line:
                            raise RuntimeError('Workspace failed to launch')
                        if line.startswith(spec['readyPrefix'] + 'http://127.0.0.1:'):
                            port = int(line.rstrip('/\n').split(':')[-1])
                        elif port and line.startswith(spec['credentialPrefix'] + f'http://127.0.0.1:{port}/?token='):
                            token = line.rsplit('=', 1)[-1].strip()
                            assert token.isalnum() and 32 <= len(token) <= 128
                            break
                    else:
                        raise RuntimeError('Missing loopback readiness')
                assert processes(profile).get(proc.pid) == str(profile / 'workspace-bin/openidea-server')
                print(f'Authenticated server startup in {time.monotonic()-started:.2f}s', flush=True)
                http = HTTPConnection('127.0.0.1', port, timeout=3)
                http.request('GET', '/api/health')
                assert json.load(http.getresponse())['status'] == 'ok'
                http.request('GET', '/boot.js')
                response = http.getresponse()
                assert response.status == 401
                response.read()
                if prior:
                    assert token != prior
                    http.request('GET', '/boot.js', headers={'Cookie': spec['cookie']+'='+prior})
                    assert http.getresponse().status == 401
                http.close()
                # A large project can generate more diagnostics than the pipe buffer.
                # Discard stderr privately once the authenticated endpoint is known.
                import threading
                def drain():
                    while proc.stderr.read(8192):
                        pass
                threading.Thread(target=drain, daemon=True).start()
                payload = f'{port} {token}\n'.encode()
                if two_services:
                    if peer is None:
                        sibling=tmp/'sibling-profile'
                        sibling.mkdir()
                        run(sibling, prior=token, project=primary, peer=port)
                        assert (primary/'shared.txt').read_bytes()==b'primary edit\n'
                        assert (project/'shared.txt').read_bytes()==(b'linked edit\n' if worktree else b'primary edit\n')
                        assert source.read_text()==before
                        if worktree:
                            assert (primary/'prices.ts').read_text()=='export const primaryOnly = 9;\n'
                        print('Both checkout contents verified',flush=True)
                    else:
                        assert peer!=port and prior
                        from contextlib import closing
                        with closing(HTTPConnection('127.0.0.1',peer,timeout=3)) as client:
                            client.request('GET','/boot.js',headers={'Cookie':spec['cookie']+'='+token})
                            assert client.getresponse().status==401
                        pair=payload+f'{peer} {prior}\n'.encode()
                        mode='linked' if worktree else 'shared'
                        if '--web' in sys.argv[2:]:
                            subprocess.run(['node',BASE/'two-services.cjs',mode],input=pair,check=True,timeout=75,
                                           env={'PATH':os.environ['PATH'],'HOME':str(tmp),'TMPDIR':str(tmp),
                                                'PLAYWRIGHT_BROWSERS_PATH':os.environ.get('PLAYWRIGHT_BROWSERS_PATH',
                                                    str(Path.home()/'Library/Caches/ms-playwright')),
                                                'NODE_PATH':str(HOST/'tools/node_modules')})
                        else:
                            subprocess.run([binary,'pair',mode],input=pair,check=True,timeout=120,env=env)
                    return token
                if '--web' in sys.argv[2:]:
                    subprocess.run(['node', BASE / 'web.cjs'], input=payload, check=True, timeout=75,
                                   env={**os.environ, 'WORKSPACE_TEST_PROGRAM':'', **debugger,
                                        'WORKSPACE_SNAPSHOT':str(tmp/'snapshot.json'), 'WORKSPACE_RESTART':'1' if prior else '0',
                                        'NODE_PATH': str(HOST / 'tools/node_modules')})
                    if '--ts-memory' in sys.argv[2:]:
                        # Only query the PIDs of children of the isolated service. pgrep
                        # performs the flag match internally and never prints arguments.
                        nodes={pid for pid,exe in processes(profile).items()
                               if exe==str(profile/'workspace-bin/node')}
                        def matches(parent, *pattern):
                            result=subprocess.run(['/usr/bin/pgrep','-P',str(parent),*pattern],
                                                  text=True,stdout=subprocess.PIPE,timeout=4)
                            assert result.returncode in (0,1)
                            return set(map(int,result.stdout.split()))
                        parent,=matches(proc.pid,'node')
                        assert parent in nodes
                        children=matches(parent,'node')
                        assert children and children.issubset(nodes)
                        limited=matches(parent,'-f',' --max-old-space-size=512 .*typescript/lib/tsserver[.]js')
                        assert limited==(set() if prior else children)
                        assert children==matches(parent,'-f','typescript/lib/tsserver[.]js')
                        assert not (project/'.openidea/settings.toml').exists()
                        assert (project/'check.ts').read_text()=='export const amount: number = "invalid";\n'
                        print('Confirmed tsserver process count',len(children),'with',len(limited),'private 512 MiB limits')
                        return token
                    if '--recovery' in sys.argv[2:]:
                        assert source.read_text()==before
                        if '--multi' in sys.argv[2:]:
                            for i in range(1,4):
                                assert (project/f'copy{i}.txt').read_text()==f'original file {i}\n'
                        if prior and '--missing' in sys.argv[2:]:
                            assert not (project/'recover.txt').exists()
                            assert (project/'moved.txt').read_text()=='original text\n'
                        else:
                            assert (project/'recover.txt').read_text()==('changed outside\n' if prior else 'original text\n')
                        return token
                    if worktree:
                        assert (primary / 'prices.ts').read_text() == 'export const primaryOnly = 9;\n'
                        assert source.read_text() == '// Linked save ' + before
                        print('Git worktree save verified. Primary checkout and its Git metadata remained isolated.')
                        return token
                    if '--display' in sys.argv[2:]:
                        assert source.read_text()==before
                        configs=[p for p in profile.rglob('*.toml') if 'workspace-bin' not in p.parts and p.stat().st_size<1024*1024]
                        assert any('vscode-macos' in p.read_text() for p in configs)
                        assert not any('vscode-macos' in p.read_text() for p in project.rglob('*.toml') if p.stat().st_size<1024*1024)
                        print('Display preferences confined to temporary service profile')
                        return token
                    if '--large-text' in sys.argv[2:]:
                        assert source.read_text()==before
                        actual=(project/'large-text.txt').read_bytes()
                        # The default editor cleanup trims only the changed line once the caret moves away.
                        if '--last-page-conflict' in sys.argv[2:]:
                            expected=large_text[:-2]+b'!\n'
                        else:
                            expected='已核对 '.encode()+first_line.rstrip(b' ')+large_text[127:]
                            assert len(expected)==len(large_text)+10-(104 if trim_fixture else 0)
                        if actual != expected:
                            first=next((i for i,(a,b) in enumerate(zip(actual,expected)) if a!=b),min(len(actual),len(expected)))
                            raise AssertionError((len(expected),len(actual),first,actual[first:first+24],actual[-36:]))
                        print('Verified entire 6 MiB text file and preserved unrelated source')
                        return token
                    if '--flutter-assets' in sys.argv[2:]:
                        assert (project/'lib/title.dart').read_text()==flutter_fixture.FIXED
                        assert (project/'.dart_tool/package_config.json').read_bytes()==packages
                        assert [p.name for p in (project/'.dart_tool').iterdir()]==['package_config.json']
                        assert not (project/'.pub-cache').exists() and not (profile/'.pub-cache').exists()
                        assert source.read_text()==before and not (project/'pubspec.lock').exists()
                        assert not (project/'build').exists() and not (profile/'workspace-bin/flutter').exists()
                        assert list((profile/'workspace-bin').glob('dart.*/dartaotruntime'))
                        return token
                    if '--dart' in sys.argv[2:]:
                        assert source.read_text()==before and (project/'pubspec.yaml').read_text()==pubspec
                        assert (project/'main.dart').read_text()=='void main() { int n = 7; print(n); }\n'
                        assert list((profile/'workspace-bin').glob('dart.*/dartaotruntime'))
                        assert not (profile/'workspace-bin/dart').exists()
                        assert not (project/'pubspec.lock').exists() and not (project/'.dart_tool').exists()
                        return token
                    if '--kotlin' in sys.argv[2:]:
                        assert source.read_text()==before
                        assert (project/'Main.kt').read_text()=='fun main() { val n = 1 }\n'
                        assert not (project/'.gradle').exists() and not (project/'build').exists()
                        return token
                    if '--java' in sys.argv[2:]:
                        assert source.read_text()==before and (project/'java-analyzer.toml').read_text()==java_config
                        assert (project/'src/Main.java').read_text()=='class Main { static int amount = "hello".length(); }\n'
                        assert not any(project.rglob('*.class')) and not (profile/'workspace-bin/java').exists()
                        assert list((profile/'workspace-bin').glob('java.*/java-analyzer'))
                        assert not (runtime/'tools/java/bin').exists()
                        print('Verified Java source correction without compilation or a JVM on the terminal path')
                        return token
                    if '--go' in sys.argv[2:]:
                        assert source.read_text()==before and (project/'go.mod').read_text()==module
                        assert not (project/'go.sum').exists() and not (project/'vendor').exists()
                        assert (project/'main.go').read_text()==('package main\nimport "fmt"\n'
                            'func main() { var amount int = 7; fmt.Println(amount) }\n')
                        stage, = (profile/'workspace-bin').glob('go.*')
                        assert (stage/'home/Library/Application Support/go/telemetry/mode').read_text()=='off\n'
                        assert not (stage/'modules').exists() or not any((stage/'modules').rglob('*.zip'))
                        assert (stage/'sdk/src').resolve()==runtime/'tools/go/src'
                        assert not (profile/'workspace-bin/go').exists()
                        return token
                    if '--rust' in sys.argv[2:] or '--rust-src' in sys.argv[2:]:
                        assert source.read_text()==before
                        assert (project/'main.rs').read_text()==rust_fixed
                        assert not any((profile/'workspace-bin'/name).exists() for name in ('rustc','cargo'))
                        assert (project/'rust-project.json').read_text()==rust_project
                        assert not (project/'target').exists()
                        return token
                    if '--web-languages' in sys.argv[2:]:
                        assert source.read_text()==before
                        assert (project/'fixture.html').read_text()=='<button>Fixture</button>\n'
                        assert (project/'fixture.css').read_text()=='p { color: blue; }\n'
                        assert (project/'fixture.pgsql').read_text()=='SELECT 42;\n'
                        assert 'workrpi-postgresql' in (profile/'config/settings.toml').read_text()
                        assert not (project/'.openidea/settings.toml').exists()
                        assert (project/'fixture.json').read_text()=='{"value": 7}\n'
                        return token
                    if '--pages' in sys.argv[2:]:
                        assert source.read_text()==before and paging.stat().st_size==256
                        return token
                    if '--review' in sys.argv[2:]:
                        assert (project/'empty.txt').read_bytes()==b''
                        assert not (project/'planned.txt').exists()
                    if {'--review','--drafts','--split','--cache'}.intersection(sys.argv[2:]):
                        assert source.read_text() == before
                        return token
                    if '--conflicts' in sys.argv[2:]:
                        assert source.read_text() == before
                        if debugger.get('WORKSPACE_LATE_WRITE'):
                            assert (project/'conflict.txt').read_bytes()==b'late external change\n'
                            if debugger.get('WORKSPACE_SAVE_COPY'):
                                copies=list(project.glob('Editor-copy-*.txt'))
                                assert sorted(p.read_bytes() for p in copies)==[b'already taken\n',b'local unsaved text\n']
                            return token
                        if debugger.get('WORKSPACE_REMOVAL'):
                            assert not (project/'conflict.txt').exists()
                            moved=project/'conflict.txt.moved'
                            if debugger.get('WORKSPACE_SAVE_COPY'):
                                copies=list(project.glob('Editor-copy-*.txt'))
                                links=[p for p in copies if p.is_symlink()]
                                assert len(links)==1 and links[0].readlink()==Path('conflict.txt')
                                assert sorted(p.read_bytes() for p in copies if not p.is_symlink())==[
                                    b'already taken\n',b'local unsaved text\n',b'replaced after create\n']
                            if debugger['WORKSPACE_REMOVAL']=='moved':
                                assert moved.read_text()=='original text\n'
                            else:
                                assert not moved.exists()
                            return token
                        if '--merge' in sys.argv[2:]:
                            assert (project / 'conflict.txt').read_text() == 'external text\n'
                            assert (project / 'other.txt').read_bytes() == '\ufefffirst\r\n中间\r\nother\r\n'.encode()
                            return token
                        assert not (project / 'conflict.txt').exists()
                        assert (project / 'conflict.txt.moved').read_text() == 'another writer updated this file again\n'
                        return token
                    assert source.read_text() == '// WorkrPi save test ' + before, 'Save not persisted or changed other text'
                    assert (project / 'workspace-check.txt').read_text() == 'works'
                    assert (project / 'check.ts').read_text().strip() == 'export const amount: number = 7;'
                    assert (project / 'check.py').read_text().strip() == 'unit_price: int = 7'
                    if not prior:
                        print('Verified on disk: editor save, isolated terminal command and no inherited service token')
                else:
                    long_idle = '--idle' in sys.argv[2:]
                    subprocess.run([binary,source,*(['idle'] if long_idle else [])], input=payload, check=True,
                                   timeout=180 if long_idle else 75)
            finally:
                if proc.poll() is None:
                    os.killpg(proc.pid, signal.SIGKILL)
                proc.wait(timeout=5)
                verify_shutdown(profile)
        return token
    previous = run(profile)
    if '--restart' in sys.argv[2:]:
        assert '--web' in sys.argv[2:]
        fresh = tmp / 'fresh-profile'
        fresh.mkdir()
        if '--recovery' in sys.argv[2:]:
            if '--missing' in sys.argv[2:]:
                (project/'recover.txt').rename(project/'moved.txt')
            else:
                (project/'recover.txt').write_text('changed outside\n')
        run(fresh, previous)
    install(bundle / 'runtime', spec['sha256'], tmp / 'config', remove=True)
    assert not runtime.exists()


if __name__ == '__main__':
    with tempfile.TemporaryDirectory() as folder:
        smoke(Path(sys.argv[1]).resolve(), Path(folder).resolve())
