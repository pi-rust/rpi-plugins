"""Compile the editable HTML into the single-file desktop inspector (64 KiB)."""
import argparse
from collections import Counter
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
    for name in ('flow', 'bots'):
        build(name, binary, args.check)


def cache_static_nodes(source, markup):
    # Cache repeated literal lookups only. Both entry scripts run after <main>.
    # Keep externally visible IDs intact for accessibility and panel automation.
    pattern = re.compile(r"\$\('([a-zA-Z][a-zA-Z0-9]*)'\)")
    ids = set(re.findall(r' id="([a-zA-Z][a-zA-Z0-9]*)"', markup))
    aliases = {key: f'__panel_{key}' for key, n in Counter(pattern.findall(source)).items()
               if n >= 2 and key in ids and key != 'isolated'}
    if not aliases:
        return source
    declarations = ','.join(f"{alias}=$('{key}')" for key, alias in aliases.items())
    source = pattern.sub(lambda match: aliases.get(match[1], match[0]), source)
    # Insert after the lookup helper and before its first use.
    split = source.index(';', source.index('document.getElementById(id)')) + 1
    return source[:split] + 'const ' + declarations + ';' + source[split:]


def compile_page(name, binary, enhanced=False, relay=False):
    page = (ROOT / f'src/{name}.html').read_text(encoding='utf-8')
    actions = json.loads((ROOT / 'panels/component.json').read_text(encoding='utf-8'))['actions']
    if name == 'flow' and 'flow-start' not in actions:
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
            if relay:
                from pack_panel import scripts, inject
                source = inject(source, 'relay-code', scripts('fingerprint', 'worker-question', 'worker-return'))
                source = inject(source, 'relay-focus', 'if(h.relay) return loadReturn(h).catch(e=>notice(e.message,true));')
                source = inject(source, 'relay-check', 'if(returnDraft && operation==="continue") await checkReturn(index,operation);')
                source = inject(source, 'relay-dismiss', 'returnDraft=null;')
                source = inject(source, 'relay-reset', 'returnDraft=null;')
                source = inject(source, 'relay-add', 'returnDraft=null;')
            if enhanced:
                # Enhanced-only hooks keep previously published bundles immutable.
                for part in (ROOT / 'src/knowledge-dispatch.js').read_text().split('// enhanced:')[1:]:
                    hook, code = part.split('\n', 1)
                    marker = '// enhanced:' + hook
                    assert source.count(marker) == 1, marker
                    source = source.replace(marker, code)
                # Repeated DOM property names occupy significant space in the
                # single-file inspector. Alias property keys, preserving IDs.
                names = ['textContent', 'replaceChildren', 'hidden', 'onclick', 'disabled',
                         'querySelector', 'querySelectorAll']
                for prop in names:
                    alias = '__dom_' + prop
                    source = re.sub(r"(\$\('[A-Za-z0-9]+'\))\." + prop + r'\b', rf'\1[{alias}]', source)
                keys = ','.join(f'__dom_{prop}="{prop}"' for prop in names)
                assignment = (ROOT / 'src/assignment.js').read_text()
                source = source.replace("'use strict';", "'use strict';let " + keys + ';\n' + assignment, 1)
            source = cache_static_nodes(source, before)
            command.append('--format=iife')
        compact = subprocess.check_output(command, text=True, input=source)
        if (enhanced or name == 'flow') and loader == 'js':
            from panel_script import packaged_script
            compact = packaged_script(compact)
        page = before + start + compact + end + after
    # Compact static markup only. Preserve text and quoted values with spaces.
    before, markup = page.split('</style>')
    markup, after = markup.split('<script>')
    markup = '\n'.join(line.lstrip() for line in markup.split('\n'))
    markup = re.sub(r'>\n<', '><', markup)
    markup = re.sub(r' (id|class|type|rows|value|role|aria-pressed)="([a-zA-Z0-9_-]+)"(?=[\s>])',
                    r' \1=\2', markup)
    page = before + '</style>' + markup + '<script>' + after
    data = page.replace('<!doctype html>', f'<!doctype html>\n<!-- Generated from src/{name}.html by build_panel.py -->').encode()
    if len(data) > 65536:
        raise SystemExit(f'Inspector exceeds 64 KiB ({len(data)} bytes)')
    return data


def build(name, binary, check):
    data = compile_page(name, binary)
    entry = ROOT / f'panels/{name}.html'
    if check:
        if entry.read_bytes() != data:
            raise SystemExit(f'Regenerate panels/{name}.html')
    else:
        entry.write_bytes(data)
    print(f'{name}: {len(data)} bytes')


if __name__ == '__main__':
    main()
