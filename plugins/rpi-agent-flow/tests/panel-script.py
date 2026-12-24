"""Round-trip all compressed scripts without running their contents."""
from pathlib import Path
import json
import os
import subprocess
import sys

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
import pack_panel as panel
from panel_script import packaged_script, deflated_script


def check(source):
    code = packaged_script(source)
    assert code == packaged_script(source) and '</script' not in code.lower()
    probe = '''const document = {createElement(type){if(type!=="script") throw Error(type);return {}},
    head:{append(tag){process.stdout.write(JSON.stringify(tag.textContent))}}};'''
    restored = subprocess.check_output(['node'], input=probe + code, text=True)
    assert json.loads(restored) == source
    compressed = deflated_script(source)
    assert compressed == deflated_script(source) and '</script' not in compressed.lower()
    restored = subprocess.check_output(['node'], input=probe + compressed, text=True)
    assert json.loads(restored) == source
    return code


if __name__ == '__main__':
    import panel_script
    for sample in ['', 'foo', '退款💡' * 300, 'a' * 150000, '</script>'+''.join(chr(i) for i in range(65535) if not 0xd800 <= i <= 0xdfff)]:
        check(sample)
    panel_script.packaged_script = check
    watch = (panel.PLUGIN / 'src/watch.html').read_text()
    watch = panel.inject(watch, 'project-panel.js', '// project-panel.js\n' + panel.scripts('fingerprint'))
    for name, title in [('board', 'Bot 工作区'), ('roadmap', 'Bot 规划'), ('workflow', 'Bot 工作流'), ('inbox', 'Bot 收件箱')]:
        result = panel.build_project_view(watch, name, title)
        assert 'TextDecoder(' in result
    assert 'TextDecoder(' in panel.build_desk(panel.project_panel(watch))
    from build_panel import compile_page
    assert b'TextDecoder(' in compile_page('bots', os.environ['ESBUILD'], enhanced=True)
    print('Static scripts decoded byte-for-byte, including UTF-8 and long overlapping copies')
