"""Build a panel-only archive for hosts already providing agent_flow."""
import argparse
import hashlib
import json
import os
import re
import shutil
import subprocess
import sys
import tempfile
from collections import Counter
from pathlib import Path

PLUGIN = Path(__file__).resolve().parent
ROOT = PLUGIN.parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from pack import pack
from screenshots import INDEX, read_png, screenshot_name


def packed_styles(css):
    """Deduplicate repeated CSS only. The script and all DOM names stay literal."""
    # Each dictionary entry may reference earlier ones. Decode in reverse order.
    # Keep tokens out of the original CSS and escape all string literals via JSON.
    if '</' in css:
        raise ValueError('Unexpected panel stylesheet delimiter')
    packed = css
    words = []
    for n in range(192):
        parts = Counter(re.findall(r'[^;{}]+', packed))
        parts.update(re.findall(r'[.#]?[a-zA-Z-]+', packed))
        parts.update(re.findall(r'var\([^)]+\)', packed))
        parts.update(re.findall(r'[^{}]+[{}]', packed))

        def saving(word):
            return (len(word.encode()) - 2) * (packed.count(word) - 1) - 5

        word = max((w for w, count in parts.items() if count > 1), key=saving, default='')
        token = chr(256 + n)
        if not word or saving(word) <= 0 or token in css:
            break
        words.append(word)
        packed = packed.replace(word, token)
    restored = packed
    for i in reversed(range(len(words))):
        restored = restored.replace(chr(256 + i), words[i])
    if restored != css:
        raise ValueError('Panel stylesheet did not round-trip')
    data = json.dumps([packed, words], ensure_ascii=False, separators=(',', ':'))
    return (f'let [css,words]={data};'
            'while(words.length)css=css.split(String.fromCharCode(255+words.length)).join(words.pop());'
            'document.getElementById("palette").textContent=css;\n')


def apply_theme(panel, common):
    # Keep the stock, compatibility and generic packages byte-identical.
    # The enhanced package uses a common control layer after the panel CSS.
    head, body = panel.split('<script>')
    before, sheet = head.split('<style>')
    css, after = sheet.split('</style>')
    styles = packed_styles(css + common)
    return (before + '<style id="palette"></style>' + after + '<script>(()=>{'
            + styles + '})();' + body)


def project_panel(text, compact=False, board=False, roadmap=False, workflow=False, inbox=False):
    marker = '// project-panel.js'
    assert text.count(marker) == 1
    text = text.replace(marker, (PLUGIN / 'src/project-panel.js').read_text())
    if compact:
        from build_panel import VERSION, cache_static_nodes
        binary = os.environ.get('ESBUILD', 'esbuild')
        if subprocess.check_output([binary, '--version'], text=True).strip() != VERSION:
            raise SystemExit(f'Use esbuild {VERSION} to reproduce the workflow')
        before, script = text.split('<script>')
        source, after = script.split('</script>')
        source = cache_static_nodes(source, before)
        # Consolidate inline styles in source order, preserving the live theme variables.
        styles = re.findall(r'<style>(.*?)</style>', before, flags=re.S)
        css = subprocess.check_output([binary, '--loader=css', '--minify', '--target=safari16'],
                                      text=True, input='\n'.join(styles))
        before = re.sub(r'<style>.*?</style>', '', before, flags=re.S)
        if board or roadmap:
            before = re.sub(r'\n +', ' ', before)
            before = re.sub(r'> +<', '><', before)
            before = re.sub(r' (id|class|type|role|data-view)="([a-zA-Z0-9_-]+)"', r' \1=\2', before)
        before = before.replace('<main>', '<style>' + css + '</style><main>', 1)
        js = subprocess.check_output([binary, '--charset=utf8', '--target=safari16', '--minify',
                                      '--format=iife'], text=True, input=source)
        if board or roadmap or workflow or inbox:
            from panel_script import packaged_script
            js = packaged_script(js)
        text = before + '<script>' + js + '</script>' + after
    if not (board or roadmap) and len(text.encode()) > 65536:
        raise ValueError('Project panel exceeds 64 KiB: %s' % len(text.encode()))
    return text


def scripts(*names):
    return '\n'.join((PLUGIN / 'src' / f'{name}.js').read_text() for name in names)


def inject(text, marker, content):
    token = '// ' + marker
    if text.count(token) != 1:
        raise ValueError(f'Expected one panel marker: {token}')
    return text.replace(token, content)


def build_project_view(watch, name, title):
    header, _ = watch.split('    <!-- desk-body -->')
    body = (PLUGIN / f'src/{name}.html').read_text()
    if 'class="panel-tabs' in body:
        header += '<style>' + (PLUGIN / 'src/panel-nav.css').read_text() + '</style>\n'
    if name in ('knowledge', 'extract'):
        shared = scripts('facts', 'knowledge')
        if name == 'extract':
            shared += scripts('reports')
        body = inject(body, 'knowledge.js', shared)
    else:
        body = inject(body, 'collaboration.js', scripts('assignment', 'collaboration'))
    if name != 'extract':
        shared = scripts('fingerprint', 'team-focus')
        if name == 'board':
            header += '<style>' + (PLUGIN / 'src/workspace.css').read_text() + '</style>\n'
            header += '<style>' + (PLUGIN / 'src/board.css').read_text() + '</style>\n'
            header += '<style>' + (PLUGIN / 'src/home.css').read_text() + '</style>\n'
            model = scripts('long-shared', 'milestone', 'project-model', 'home-data')
            shared += 'const homeData = (() => {\n' + model + '\nreturn {readProject, assess, resolvePlan};})();\n'
            shared += scripts('home', 'transfer', 'member-records') + '\n'
            shared += scripts('snapshot', 'tasks', 'board-cards', 'board-view') + '\n'
            shared += scripts('center', 'workspace', 'activity', 'hub', 'routes', 'schedule')
            shared += 'const readFacts=(()=>{' + scripts('facts') + 'return book})();'
        body = inject(body, 'project-panel.js', '// project-panel.js\n' + shared)
    if name in ('workflow', 'roadmap'):
        helpers = scripts('knowledge-dispatch').split('// enhanced:')[1]
        body = inject(body, 'knowledge-dispatch', helpers.split('\n', 1)[1])
    if name == 'knowledge':
        body = body.replace('<!-- team-cycle -->', (PLUGIN / 'src/team-cycle.html').read_text())
        cycle = scripts('long-shared', 'roles', 'templates', 'milestone', 'long-core', 'team-cycle')
        body = inject(body, 'team-cycle.js', 'const cycle = (() => {\n' + cycle + '\nreturn {reset};})();')
    if name == 'workflow':
        body = inject(body, 'templates.js', scripts('templates', 'recommend'))
        shared = scripts('roles', 'reports', 'roster-fit', 'kickoff-model', 'kickoff')
        shared += 'const factsApi = (() => {\n' + scripts('facts')
        shared += 'return {book, fields, addCandidate, kinds};})();\n'
        body = inject(body, 'automation.js', shared + scripts('automation', 'team-load', 'dispatch', 'followup'))
    if name in ('roadmap','inbox'):
        header += '<style>' + (PLUGIN / 'src/project-graph.css').read_text() + '</style>\n'
    if name == 'inbox':
        header += '<style>' + (PLUGIN / 'src/project-reports.css').read_text() + '</style>\n'
        body = body.replace('<!-- project-reports -->', (PLUGIN / 'src/project-reports.html').read_text())
        # Local helpers use roadmap scopes. Keep the inbox conversation and mail stores independent.
        body = inject(body, 'assignment-inbox.js', scripts('reports', 'assignment-inbox'))
        reports = scripts('long-shared', 'milestone', 'project-model', 'portfolio-data', 'project-graph', 'project-lead', 'project-reports')
        body = inject(body, 'project-reports.js', 'const resetReports = (()=>{\n' + reports + '\nreturn resetView;})();')
    if name == 'roadmap':
        header += '<style>' + (PLUGIN / 'src/portfolio.css').read_text() + '</style>\n'
        body = body.replace('<!-- project-overview -->', (PLUGIN / 'src/portfolio.html').read_text())
        body = inject(body, 'portfolio.js', scripts('project-model', 'portfolio-data', 'project-graph', 'portfolio'))
        body = inject(body, 'long.js', scripts('long-shared', 'templates', 'recommend', 'milestone', 'long-core', 'long'))
    return project_panel(header.replace('Bot 巡检', title) + body,
                         compact=True, board=name == 'board', roadmap=name == 'roadmap', workflow=name == 'workflow', inbox=name == 'inbox')


def build_desk(panel):
    # Reuse the inspector bridge, storage validation and watch editor. The
    # dashboard never arms checks outside the explicit inspection view.
    fragment = (PLUGIN / 'src/desk.html').read_text()
    _, fragment = fragment.split('<style>')
    css, fragment = fragment.split('</style>')
    body, script = fragment.split('<script>')
    script, tail = script.split('</script>')
    assert not tail.strip()
    for marker, text in [('/* desk-style */', css), ('<!-- desk-body -->', body),
                         ('// desk-script', script), ('<h1>Bot 巡检</h1>', '<h1>Bot 工作台</h1>'),
                         ('<title>Bot 巡检</title>', '<title>Bot 工作台</title>')]:
        assert panel.count(marker) == 1, marker
        panel = panel.replace(marker, text)
    # Keep the enhanced dashboard within the single-panel byte limit.
    from build_panel import VERSION, cache_static_nodes
    binary = os.environ.get('ESBUILD', 'esbuild')
    if subprocess.check_output([binary, '--version'], text=True).strip() != VERSION:
        raise SystemExit(f'Use esbuild {VERSION} to reproduce the dashboard')
    before, body = panel.split('<script>')
    source, after = body.split('</script>')
    source += scripts('long-shared', 'milestone', 'long-core', 'long', 'roles', 'team-load',
                      'roster-fit', 'team-match', 'organization', 'abilities')
    markup, css = before.split('<style>')
    css, body = css.split('</style>')
    css = subprocess.check_output([binary, '--loader=css', '--minify', '--target=safari16'],
                                  text=True, input=css)
    # Only remove whitespace between block tags in the static dashboard shell.
    body = '\n'.join(line.lstrip() for line in body.split('\n'))
    body = re.sub(r'>(?:\n)+(?=<(?:/?(?:section|div|article|nav|label|header|main|details|button|option|select)\b))','>',body)
    body = re.sub(r' (id|class|type|rows|value|role|aria-pressed)="([a-zA-Z0-9_-]+)"(?=[\s>])',
                  r' \1=\2', body)
    before = markup + '<style>' + css + '</style>' + body
    source = cache_static_nodes(source, panel.split('<script>')[0])
    compact = subprocess.check_output([binary, '--charset=utf8', '--target=safari16',
                                       '--minify', '--format=iife'], text=True, input=source)
    from panel_script import packaged_script
    panel = before + '<script>' + packaged_script(compact) + '</script>' + after
    if len(panel.encode('utf-8')) > 65536:
        raise ValueError('Bot dashboard exceeds the 64 KiB panel limit')
    return panel


def release_screenshots(output, entry, tag):
    shots = []
    for number, (filename, alt) in enumerate([
        ('assignment-taken.png', '确认接管原任务并查看责任链'),
        ('assignment-returned.png', '退回任务后核对来源待办'),
        ('assignment-delivered.png', '来源负责人确认接收批次交付'),
    ], 1):
        data = read_png(PLUGIN / 'preview' / filename)
        name = screenshot_name(entry['id'], entry['version'], number)
        (output / name).write_bytes(data)
        shots.append({'file': name, 'alt': alt, 'sha256': hashlib.sha256(data).hexdigest()})
    gallery = {'id': entry['id'], 'version': entry['version'], 'screenshots': shots}
    for name, entries in [('plugin-index.json', [entry]), (INDEX, [gallery])]:
        index = {'schemaVersion': 1, 'plugins': entries, 'releaseTag': tag}
        (output / name).write_text(json.dumps(index, ensure_ascii=False, indent=2) + '\n', encoding='utf-8')


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    profile = parser.add_mutually_exclusive_group()
    profile.add_argument('--compat', action='store_true', help='keep Bots in memory on stock WorkrPi 0.1.59')
    profile.add_argument('--project', action='store_true', help='use generic project actions and local session APIs')
    profile.add_argument('--enhanced', action='store_true', help='include the native worktree controls')
    parser.add_argument('--release-assets', type=Path, metavar='DIRECTORY',
                        help='write the enhanced preview TAR and release indexes')
    args = parser.parse_args()
    if args.release_assets and (not args.enhanced or
            (args.release_assets.exists() and any(args.release_assets.iterdir()))):
        parser.error('--release-assets requires --enhanced and an empty output directory')
    manifest = json.loads((PLUGIN / 'plugin.json').read_text())
    manifest.pop('resources')
    manifest.pop('screenshotCapture')
    assert manifest['version'] == '0.2.49', 'allocate fresh panel-only versions'
    if args.enhanced or args.project:
        manifest['version'] = '0.52.0' if args.enhanced else '0.3.10'
        for location, slot in [('create', 'project.create.actions'), ('menu', 'project.row.menu')]:
            manifest['contributions'].append({
                'type': 'ui', 'id': f'bots-{location}', 'slot': slot,
                'title': '新建 Bot', 'scope': 'project', 'action': {'type': 'openPanel', 'target': 'bots'},
            })
    else:
        manifest['version'] = '0.2.51' if args.compat else '0.2.50'
    with tempfile.TemporaryDirectory(prefix='rpi-agent-flow-') as tmp:
        root = Path(tmp)
        shutil.copytree(PLUGIN / 'panels', root / 'panels')
        component = root / 'panels/component.json'
        spec = json.loads(component.read_text())
        spec['version'] = manifest['version']
        if args.compat:
            for action in ('bots-get', 'bots-set'):
                del spec['actions'][action]
            html = root / 'panels/bots.html'
            text = html.read_text()
            assert '<html lang="zh-CN">' in text
            html.write_text(text.replace('<html lang="zh-CN">', '<html lang="zh-CN" data-volatile>'))
        if args.enhanced or args.project:
            bots = root / 'panels/bots.html'
            bots.write_text(bots.read_text().replace('<html lang="zh-CN">', '<html lang="zh-CN" data-home>'))
            spec['actions']['entries'] = {'capability': 'desktop.setProjectEntries'}
            for action, capability in [('bot-open', 'openProjectSession'), ('models', 'listProjectModels')]:
                spec['actions'][action] = {'capability': 'desktop.' + capability, 'localOnly': True}
        if args.enhanced:
            manifest['contributions'].extend([
                {'type': 'ui', 'id': 'desk-open', 'slot': 'sidebar.entries', 'scope': 'project',
                 'title': 'Bot 工作台', 'action': {'type': 'openPanel', 'target': 'desk'}},
                {'type': 'ui', 'id': 'desk', 'slot': 'inspector.tabs', 'scope': 'project',
                 'title': 'Bot 工作台', 'text': '查看当前项目的成员、目标、待处理事项与巡检。'},
                {'type': 'ui', 'id': 'knowledge-open', 'slot': 'sidebar.entries', 'scope': 'project',
                 'title': '项目知识', 'action': {'type': 'openPanel', 'target': 'knowledge'}},
                {'type': 'ui', 'id': 'knowledge', 'slot': 'inspector.tabs', 'scope': 'project',
                 'title': '项目知识', 'text': '审核、维护和选取项目共享知识。'},
                {'type': 'ui', 'id': 'extract', 'slot': 'inspector.tabs', 'scope': 'session',
                 'title': '记忆摘录', 'text': '从本次会话的 OptChat 结果或 Worker 报告摘录候选。'},
                {'type': 'ui', 'id': 'roadmap-open', 'slot': 'sidebar.entries', 'scope': 'project',
                 'title': 'Bot 规划', 'action': {'type': 'openPanel', 'target': 'roadmap'}},
                {'type': 'ui', 'id': 'roadmap', 'slot': 'inspector.tabs', 'scope': 'project',
                 'title': 'Bot 规划', 'text': '规划长期目标的阶段、工作流与交付复盘。'},
                {'type': 'ui', 'id': 'workflow-open', 'slot': 'sidebar.entries', 'scope': 'project',
                 'title': 'Bot 工作流', 'action': {'type': 'openPanel', 'target': 'workflow'}},
                {'type': 'ui', 'id': 'workflow', 'slot': 'inspector.tabs', 'scope': 'project',
                 'title': 'Bot 工作流', 'text': '复用多成员工作流，核对依赖、授权和运行记录。'},
                {'type': 'ui', 'id': 'board-open', 'slot': 'sidebar.entries', 'scope': 'project',
                 'title': 'Bot 工作区', 'action': {'type': 'openPanel', 'target': 'board'}},
                {'type': 'ui', 'id': 'board', 'slot': 'inspector.tabs', 'scope': 'project',
                 'title': 'Bot 工作区', 'text': '在协作中心处理审批、答复和阻塞，查看团队、目标和成员负载。'},
                {'type': 'ui', 'id': 'inbox-open', 'slot': 'sidebar.entries', 'scope': 'project',
                 'title': 'Bot 收件箱', 'action': {'type': 'openPanel', 'target': 'inbox'}},
                {'type': 'ui', 'id': 'inbox', 'slot': 'inspector.tabs', 'scope': 'project',
                 'title': 'Bot 收件箱', 'text': '转交目标、请求协助、答复和跟踪复核。'},
                {'type': 'ui', 'id': 'watch-open', 'slot': 'sidebar.entries', 'scope': 'project',
                 'title': 'Bot 巡检', 'action': {'type': 'openPanel', 'target': 'watch'}},
                {'type': 'ui', 'id': 'watch', 'slot': 'inspector.tabs', 'scope': 'project',
                 'title': 'Bot 巡检', 'text': '在本机项目中按计划检查 Git 状态并提醒。'},
            ])
            # Keep project shortcuts available on request without taking space
            # from conversations. The rail targets only the project inspector.
            for entry in manifest['contributions']:
                if entry['id'] == 'extract':
                    entry['when'] = {'section': 'flow-navigation', 'field': 'excerpts', 'equals': True}
                if entry['slot'] == 'sidebar.entries' or entry['id'] == 'watch':
                    entry['when'] = {'section': 'flow-navigation', 'field': 'sidebar-links', 'equals': True}
            manifest['contributions'].extend([
                {'type': 'ui', 'id': 'flow-rail', 'slot': 'sidebar.rail.actions', 'scope': 'project',
                 'title': 'Bot 协作中心', 'icon': 'workflow', 'action': {'type': 'openPanel', 'target': 'board'}},
                {'type': 'ui', 'id': 'flow-navigation', 'slot': 'settings.sections', 'title': 'Bot 导航',
                 'fields': [{'type': 'toggle', 'id': 'sidebar-links', 'label': '在会话侧栏显示 Bot 快捷入口并启用独立巡检标签',
                             'default': False},
                            {'type': 'toggle', 'id': 'excerpts', 'label': '在会话中显示记忆摘录标签', 'default': False}]},
            ])
            watch = (PLUGIN / 'src/watch.html').read_text()
            watch = inject(watch, 'project-panel.js', '// project-panel.js\n' + scripts('fingerprint'))
            (root / 'panels/watch.html').write_text(project_panel(watch, compact=True))
            for name, title in [('knowledge', '项目知识'), ('extract', '记忆摘录'),
                                ('board', 'Bot 工作区'), ('inbox', 'Bot 收件箱'),
                                ('workflow', 'Bot 工作流'), ('roadmap', 'Bot 规划')]:
                (root / f'panels/{name}.html').write_text(build_project_view(watch, name, title))
                spec['panels'].append({'id': name, 'slot': 'inspector.tabs', 'title': title,
                                       'entry': f'{name}.html', 'protocol': 1})
            (root / 'panels/desk.html').write_text(build_desk(project_panel(watch)))
            spec['panels'].append({'id': 'desk', 'slot': 'inspector.tabs', 'title': 'Bot 工作台',
                                   'entry': 'desk.html', 'protocol': 1})
            spec['panels'].append({'id': 'watch', 'slot': 'inspector.tabs', 'title': 'Bot 巡检',
                                   'entry': 'watch.html', 'protocol': 1})
            spec['actions']['watch-git'] = {'capability': 'desktop.git.status', 'localOnly': True}
            spec['actions']['watch-notify'] = {'capability': 'desktop.notify'}
            from build_panel import compile_page
            content = compile_page('bots', os.environ.get('ESBUILD', 'esbuild'), enhanced=True).decode()
            content = content.replace('<html lang="zh-CN">', '<html lang="zh-CN" data-home data-workers>')
            if len(content.encode()) > 65536:
                raise ValueError('Enhanced Bots exceeds 64 KiB')
            bots.write_text(content)
            for action, capability in [('plan', 'agent.run'), ('flow-start', 'startAgentFlow'), ('flow-open', 'openAgentFlowWorker'),
                                       ('flow-state', 'observeAgentFlow'), ('flow-control', 'controlAgentFlow')]:
                spec['actions'][action] = {'capability': 'desktop.' + capability, 'localOnly': True}
            html = root / 'panels/flow.html'
            text = html.read_text()
            assert ' data-compat>' in text
            html.write_text(text.replace(' data-compat>', '>').replace(
                '此版本使用共享目录。', '独立工作树由本机桌面直接启动。'))
            common = subprocess.check_output(
                [os.environ.get('ESBUILD', 'esbuild'), '--loader=css', '--minify', '--target=safari16'],
                input=(PLUGIN / 'src/panel-ui.css').read_text(), text=True)
            for page in (root / 'panels').glob('*.html'):
                styled = apply_theme(page.read_text(), common)
                size = len(styled.encode())
                if size > 65536:
                    raise ValueError(f'{page.name} exceeds 64 KiB: {size}')
                page.write_text(styled)
        component.write_text(json.dumps(spec, ensure_ascii=False, indent=2) + '\n')
        if args.release_assets:
            entry = pack(root, manifest, root, args.release_assets, None)
            release_screenshots(args.release_assets, entry, f'{entry["id"]}-v{entry["version"]}-preview')
        else:
            pack(root, manifest, root, ROOT / 'dist', 'macos-aarch64')


if __name__ == '__main__':
    main()
