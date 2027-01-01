"""macOS regression for a busy bundled Node service outliving its parent."""
import os
from pathlib import Path
import selectors
import shutil
import signal
import subprocess
import sys
import tempfile
import time

PLUGIN = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(PLUGIN))
from distribution import runtime_argument


def run(runtime):
    host = Path(os.environ.get('RPI_WORK', PLUGIN.parents[2] / 'rpi-work'))
    policy = (host / 'apps/work-desktop/src/plugins/ui/provider/workspace.sb').read_text()
    with tempfile.TemporaryDirectory() as scratch:
        root = Path(scratch).resolve()
        exe = root / 'node'
        shutil.copyfile(runtime / 'tools/node', exe)
        exe.chmod(0o500)
        guard = root / 'language-lifetime.cjs'
        shutil.copyfile(runtime / 'tools/language-lifetime.cjs', guard)
        project = root / 'project'
        project.mkdir()
        # The service has its own process group. Its main thread never runs timers.
        busy = "require('fs').writeFileSync('ready',String(process.pid));const end=Date.now()+12000;while(Date.now()<end){}"
        argv = ['/usr/bin/sandbox-exec', '-D', f'RUNTIME={runtime}', '-D', f'PROFILE={root}',
                '-D', f'PROJECT={project}', '-p', policy, str(exe), '-e', busy]
        env = {'PATH': '/usr/bin:/bin', 'HOME': str(root), 'TMPDIR': str(root),
               'NODE_OPTIONS': f'--require "{guard}"'}
        launcher = ('import sys,subprocess; p=subprocess.Popen(sys.argv[1:], start_new_session=True);'
                    'print(p.pid,flush=True);sys.stdin.read(1)')
        with subprocess.Popen([sys.executable, '-c', launcher, *argv], env=env, cwd=root,
                              stdin=subprocess.PIPE, stdout=subprocess.PIPE, text=True) as parent:
            with selectors.DefaultSelector() as selector:
                selector.register(parent.stdout, selectors.EVENT_READ)
                assert selector.select(5), 'Fixture child did not start'
                child = int(parent.stdout.readline())

            def alive():
                probe = subprocess.run(['ps', '-p', str(child), '-o', 'comm='], text=True, capture_output=True)
                return probe.stdout.strip() == str(exe)

            try:
                timeout = time.monotonic() + 5
                while not (root / 'ready').exists() and time.monotonic() < timeout:
                    time.sleep(0.05)
                assert (root / 'ready').read_text() == str(child) and alive()
                # Let the watcher observe the live parent at least once.
                time.sleep(0.9)
                assert alive()
                parent.stdin.close()
                parent.wait(timeout=3)
                end = time.monotonic() + 7
                while alive() and time.monotonic() < end:
                    time.sleep(0.15)
                assert not alive(), 'Busy service survived parent exit for seven seconds'
                print('Busy Node service stayed alive with its parent and stopped after parent exit')
            finally:
                if parent.poll() is None:
                    parent.kill()
                    parent.wait()
                if alive():
                    os.kill(child, signal.SIGKILL)


if __name__ == '__main__':
    run(runtime_argument())
