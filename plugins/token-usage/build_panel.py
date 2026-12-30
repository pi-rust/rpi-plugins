"""Build the sandboxed HTML entry within WorkrPi's 64 KiB limit."""
import argparse
import os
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
        raise SystemExit(f'Expected esbuild {VERSION}')
    html = (ROOT/'src/usage.html').read_text(encoding='utf-8')
    for tag, loader in [('style', 'css'), ('script', 'js')]:
        prefix, body = html.split(f'<{tag}>')
        code, suffix = body.split(f'</{tag}>')
        # Scope the entry script so esbuild can shorten top-level identifiers too.
        flags = ['--format=iife'] if loader == 'js' else []
        compiled = subprocess.check_output([binary, f'--loader={loader}', '--charset=utf8',
            '--target=safari16', '--minify', *flags], input=code, text=True)
        html = f'{prefix}<{tag}>\n{compiled}</{tag}>{suffix}'
    data = html.encode('utf-8')
    if len(data) > 65536:
        raise SystemExit('Panel exceeds 64 KiB')
    target = ROOT/'panels/usage.html'
    if args.check:
        if target.read_bytes() != data:
            raise SystemExit('Rebuild the Token Usage panel')
    else:
        target.write_bytes(data)
    print(f'{target.name} {len(data)} bytes')


if __name__ == '__main__':
    main()
