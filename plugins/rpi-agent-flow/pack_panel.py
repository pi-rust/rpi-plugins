"""Build a panel-only archive for hosts already providing agent_flow."""
import argparse
import json
import shutil
import sys
import tempfile
from pathlib import Path

PLUGIN = Path(__file__).resolve().parent
ROOT = PLUGIN.parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from pack import pack


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--compat', action='store_true', help='omit capabilities unavailable in stock WorkrPi 0.1.59')
    args = parser.parse_args()
    manifest = json.loads((PLUGIN / 'plugin.json').read_text())
    manifest.pop('resources')
    manifest.pop('screenshotCapture')
    assert manifest['version'] in ('0.2.13', '0.13.2'), 'allocate fresh panel-only versions'
    manifest['version'] = '0.2.14' if manifest['version'] == '0.2.13' else ('0.2.15' if args.compat else '0.13.3')
    with tempfile.TemporaryDirectory(prefix='rpi-agent-flow-') as tmp:
        root = Path(tmp)
        shutil.copytree(PLUGIN / 'panels', root / 'panels')
        component = root / 'panels/component.json'
        spec = json.loads(component.read_text())
        spec['version'] = manifest['version']
        if args.compat and 'flow-start' in spec['actions']:
            manifest['contributions'][0].pop('icon', None)
            for action in ('flow-start', 'flow-open', 'flow-state', 'flow-control'):
                del spec['actions'][action]
            manifest['contributions'][1]['text'] = '在本机 RPI 会话中使用 agent_flow 编排并行任务。'
            html = root / 'panels/flow.html'
            text = html.read_text()
            assert '<html lang="zh-CN">' in text
            html.write_text(text.replace('<html lang="zh-CN">', '<html lang="zh-CN" data-compat>').replace(
                '独立工作树由本机桌面直接启动。', '此兼容版使用共享目录。'))
        component.write_text(json.dumps(spec, ensure_ascii=False, indent=2) + '\n')
        pack(root, manifest, root, ROOT / 'dist', 'macos-aarch64')


if __name__ == '__main__':
    main()
