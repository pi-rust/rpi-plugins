"""Pack and open all twelve integration candidates with explicitly supplied local dependencies."""
import argparse
import hashlib
import json
from pathlib import Path
import shutil
import subprocess
import tempfile
import tarfile

from desktop import test
from install import inspect
from pack import pack
from plugin_dependencies import dependency_index, from_archive

ROOT = Path(__file__).resolve().parents[2]
PLUGINS = ('file-compare', 'git-workbench', 'job-scheduler', 'markdown-preview',
           'project-knowledge', 'project-runner', 'prompt-manager', 'requirement-polisher',
           'rpi-agent-flow', 'rpi-browser', 'session-trace', 'token-usage')
TARGET = 'macos-aarch64'


class Candidates:
    def __init__(self, output, flow_library, context_library):
        self.context = context_library.resolve(strict=True)
        self.panels = [ROOT / 'plugins' / name for name in PLUGINS]
        self.archives = {}
        if output.exists() and any(output.iterdir()):
            raise ValueError('Use an empty candidate directory')
        output.mkdir(parents=True, exist_ok=True)
        entries, requirements = [], []
        with tempfile.TemporaryDirectory() as tmp:
            libs = Path(tmp)
            (libs / TARGET).mkdir()
            shutil.copyfile(flow_library.resolve(strict=True), libs / TARGET / 'librpi_agent_flow.dylib')
            for directory in self.panels:
                manifest = json.loads((directory / 'plugin.json').read_bytes())
                manifest.pop('screenshotCapture', None)
                name = directory.name
                if manifest['id'] != name:
                    raise ValueError('Mismatched plugin name')
                target = TARGET if name == 'rpi-agent-flow' else None
                entry = pack(directory, manifest, libs, output, target, requirements=requirements)
                entries.append(entry)
                suffix = f'-{target}-local' if target else ''
                path = output / f"{name}-{entry['version']}{suffix}.tar"
                if from_archive(path) != requirements[-1]:
                    raise ValueError('Archive metadata mismatch')
                self.archives[name] = (path, entry['sha256'])
        (output / 'plugin-dependencies.json').write_bytes(dependency_index(requirements))
        (output / 'plugin-index.json').write_text(json.dumps({'schemaVersion': 1, 'plugins': entries}, indent=2) + '\n')

    def prepare(self, root, env):
        subprocess.run([env['RPI_WORK_RPI_BIN'], 'import', 'extension', 'rpi-context', '--scope', 'global',
                        '--path', self.context, '--version', '0.2.0'], check=True, cwd=root, env=env,
                       stdout=subprocess.DEVNULL, timeout=60)

    def inspect(self, plugin):
        path, digest = self.archives[plugin]
        if plugin not in ('token-usage', 'rpi-agent-flow'):
            manifest, grants, actual = inspect(path)
            assert actual == digest
            return path, manifest, grants
        if hashlib.sha256(path.read_bytes()).hexdigest() != digest:
            raise ValueError('Native candidate changed')
        with tarfile.open(path, 'r:') as tar:
            manifest = json.load(tar.extractfile('plugin.json'))
            component = json.load(tar.extractfile('panels/component.json'))
        assert manifest['id'] == component['id'] == plugin
        assert manifest['version'] == component['version']
        return path, manifest, sorted({a['capability'] for a in component['actions'].values()})


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    for name in ['cli', 'desktop', 'output', 'flow_library', 'context_library']:
        parser.add_argument(name, type=Path)
    args = parser.parse_args()
    candidates = Candidates(args.output.resolve(), args.flow_library, args.context_library)
    test(args.cli.resolve(strict=True), args.desktop.resolve(strict=True), args.output.resolve(), candidates=candidates)
