"""Compile the editable HTML into the single-file desktop inspector (64 KiB)."""
import argparse
import json
import os
import re
from pathlib import Path
import subprocess

ROOT = Path(__file__).resolve().parent
VERSION = '0.25.12'


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--check', action='store_true')
    args = parser.parse_args()
    binary = os.environ.get('ESBUILD', 'esbuild')
    if subprocess.check_output([binary, '--version'], text=True).strip() != VERSION:
        raise SystemExit(f'Use esbuild {VERSION} to reproduce the panel')
    page = (ROOT / 'src/flow.html').read_text(encoding='utf-8')
    actions = json.loads((ROOT / 'panels/component.json').read_text(encoding='utf-8'))['actions']
    if 'flow-start' not in actions:
        page = page.replace('<html lang="zh-CN">', '<html lang="zh-CN" data-compat>').replace(
            '独立工作树由本机桌面直接启动。', '此版本使用共享目录。')
    for tag, loader in [('style', 'css'), ('script', 'js')]:
        start, end = f'<{tag}>', f'</{tag}>'
        if page.count(start) != 1 or page.count(end) != 1:
            raise SystemExit(f'Expected one inline {tag}')
        before, body = page.split(start)
        source, after = body.split(end)
        command = [binary, f'--loader={loader}', '--charset=utf8', '--target=safari16', '--minify']
        if loader == 'js':
            command.append('--format=iife')
        compact = subprocess.check_output(command, text=True, input=source)
        page = before + start + compact + end + after
    # Compact static markup only. Preserve text and quoted values with spaces.
    before, markup = page.split('</style>')
    markup, after = markup.split('<script>')
    markup = '\n'.join(line.lstrip() for line in markup.split('\n'))
    markup = re.sub(r'>\n<', '><', markup)
    markup = re.sub(r' (id|class|type|rows|value|role|aria-pressed)="([a-zA-Z0-9_-]+)"(?=[\s>])',
                    r' \1=\2', markup)
    page = before + '</style>' + markup + '<script>' + after
    data = page.replace('<!doctype html>', '<!doctype html>\n<!-- Generated from src/flow.html by build_panel.py -->').encode()
    if len(data) > 65536:
        raise SystemExit(f'Inspector exceeds 64 KiB ({len(data)} bytes)')
    entry = ROOT / 'panels/flow.html'
    if args.check:
        if entry.read_bytes() != data:
            raise SystemExit('Regenerate panels/flow.html')
    else:
        entry.write_bytes(data)
    print(f'{len(data)} bytes')


if __name__ == '__main__':
    main()
