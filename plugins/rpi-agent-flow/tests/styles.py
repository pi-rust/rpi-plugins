"""Check the packed workspace stylesheet against esbuild's CSS, including literal tildes."""
import json
import os
from pathlib import Path
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pack_panel as panel


def check(css):
    source = panel.packed_styles(css)
    js = "const sheet={};const document={getElementById:id=>id==='palette'?sheet:null};\n"
    output = subprocess.check_output(['node'], text=True,
        input=js + source + 'process.stdout.write(JSON.stringify(sheet.textContent));')
    assert json.loads(output) == css


if __name__ == '__main__':
    import re
    src = panel.PLUGIN / 'src'
    styles = []
    for name in ['watch.html', 'panel-nav.css', 'workspace.css', 'board.css', 'home.css', 'panel-ui.css']:
        text = (src / name).read_text()
        styles.extend(re.findall(r'<style>(.*?)</style>', text, re.S) if name.endswith('html') else [text])
    css = subprocess.check_output([os.environ.get('ESBUILD', 'esbuild'), '--loader=css', '--minify',
                                   '--target=safari16'], text=True, input='\n'.join(styles))
    check(css)
    check('')
    check('a{content:"Āā$&~"}' * 24)
    check('a~b{content:"~z~~";color:var(--fg)}' * 20)
    print('Workspace CSS round-trip passed:', len(css.encode()), 'bytes')
