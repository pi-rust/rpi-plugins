"""Offline tests for compatibility declarations and published metadata."""
import io
import json
from pathlib import Path
import sys
import tarfile
import tempfile
import unittest

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / 'scripts'))
from plugin_dependencies import INDEX, compatibility, dependency_index, from_archive
from pack import pack
from release import verify_index


class PluginDependencies(unittest.TestCase):
    def setUp(self):
        self.manifest = {'id': 'demo', 'name': 'Demo', 'version': '1.0.0', 'schemaVersion': 2,
                         'engines': {'work': '>=0.1.90, <0.2.0'},
                         'dependencies': [{'kind': 'extension', 'name': 'other', 'version': '^1.0'}]}

    def test_repository_manifests(self):
        for path in ROOT.glob('plugins/*/plugin.json'):
            with self.subTest(plugin=path.parent.name):
                component = path.parent / 'panels/component.json'
                panel = json.loads(component.read_bytes()) if component.exists() else None
                item = compatibility(json.loads(path.read_bytes()), panel)
                if panel:
                    self.assertEqual(item['version'], panel['version'])
                    self.assertEqual(set(item['panelCapabilities']),
                                     {action['capability'] for action in panel.get('actions', {}).values()})

    def test_workspace_panels(self):
        for name, slot in [('database-manager', 'workspace.center.tabs'),
                           ('file-compare', 'workspace.editor.tabs'),
                           ('project-runner', 'workspace.bottom.panels')]:
            with self.subTest(plugin=name):
                root = ROOT / 'plugins' / name
                manifest = json.loads((root / 'plugin.json').read_bytes())
                panel = json.loads((root / 'panels/component.json').read_bytes())
                self.assertEqual(manifest['engines']['work'], '>=0.1.94, <0.2.0')
                ui = {item['slot']: item for item in manifest['contributions'] if item['type'] == 'ui'}
                self.assertTrue(all(item['scope'] == 'project' for item in ui.values()))
                self.assertEqual(ui['project.tree.actions']['action'], {'type': 'openPanel', 'target': 'main'})
                self.assertEqual(ui[slot]['id'], 'main')
                self.assertEqual([(p['id'], p['slot']) for p in panel['panels']], [('main', slot)])
                if name == 'file-compare':
                    self.assertEqual(ui['file.tree.menu']['id'], 'compare-left')
                    self.assertEqual(ui['file.tree.menu']['action'], {'type': 'runAction', 'target': 'main'})
                    self.assertEqual(panel['actions']['takeSelection'],
                                     {'capability': 'desktop.takeUiAction', 'localOnly': True})

    def test_missing_or_malformed_requirements_fail(self):
        dep = self.manifest['dependencies'][0]
        for change in [{'engines': {}}, {'engines': {'work': 'latest'}}, {'schemaVersion': 1},
                       {'dependencies': [dict(dep, version='')]}, {'dependencies': [dict(dep, version='latest')]},
                       {'dependencies': [dict(dep, sha256='broken')]}, {'dependencies': [dict(dep, bundle='other')]},
                       {'dependencies': [dep, dict(dep, name='OTHER')]}, {'dependencies': [dict(dep, name='../x')]}]:
            with self.subTest(change=change), self.assertRaises(ValueError):
                compatibility(self.manifest | change)

    def worker(self, activation='project', *permissions):
        return self.manifest | {'background': {'activation': activation, 'permissions': ['background.run', *permissions]}}

    def test_worker_entries_and_permissions_round_trip(self):
        for activation, extra, scripts in [
            ('startup', ['background.hooks.observe', 'background.hooks.intercept'], ['main.js']),
            ('onDemand', ['background.connect.other.plugin'], ['main.js']),
            ('project', ['background.host.tasks.status', 'background.host.observeLifecycle'], ['project.js']),
            ('onDemand', ['background.host.state.get', 'background.services.call'], ['main.js', 'project.js']),
            ('startup', ['background.host.setUiItems'], ['main.js', 'project.js']),
        ]:
            with self.subTest(activation=activation, extra=extra), tempfile.TemporaryDirectory() as tmp:
                root = Path(tmp)
                (root / 'background').mkdir()
                manifest = self.worker(activation, *extra)
                for script in scripts:
                    (root / 'background' / script).write_bytes(b'/' * (256 * 1024))
                entries = []
                pack(root, manifest, None, root, None, requirements=entries)
                path = root / 'demo-1.0.0.tar'
                with tarfile.open(path, 'r:') as archive:
                    self.assertCountEqual(archive.getnames(), ['plugin.json', *('background/' + s for s in scripts)])
                    self.assertEqual(json.load(archive.extractfile('plugin.json')), manifest)
                self.assertEqual(entries, [from_archive(path)])
                self.assertEqual(entries[0]['background'], {'activation': activation,
                                                            'permissions': sorted(['background.run', *extra])})
                self.assertEqual(entries[0]['panelCapabilities'], [])

    def test_worker_permissions_fail_closed(self):
        valid = self.worker('project', 'background.host.state.get')
        grants = valid['background']['permissions']
        for worker in [None, {}, dict(valid['background'], entry='../project.js'),
                       dict(valid['background'], activation='always'),
                       *(dict(valid['background'], permissions=p) for p in [grants[1:], [*grants, grants[0]],
                         [], 'background.run', [*grants, {}], [*grants, 'background.tools.provide']])]:
            with self.subTest(worker=worker), self.assertRaises(ValueError):
                compatibility(self.manifest | {'background': worker})
        for name in ['background.hooks.transform', 'background.hooks.intercept', 'background.connect.demo',
                     'background.connect.abc..plugin', 'background.connect.' + 'x' * 65, 'desktop.setUiItems',
                     'background.host.capabilities.get', 'background.host.sessions.open', 'background.host.browser.read',
                     'background.host.takeUiAction', 'background.host.readUiAttachment', 'background.host.observeInput',
                     'background.host.insertDraft', 'background.host.node.jobs.list', 'background.host.tasks.unknown']:
            with self.subTest(permission=name), self.assertRaises(ValueError):
                compatibility(self.worker('startup', name))
        peers = ['background.connect.peer' + str(i) for i in range(32)]
        compatibility(self.worker('startup', *peers[:-1]))
        for manifest in [self.worker(), self.worker('startup', *peers),
                         valid | {'dependencies': [], 'schemaVersion': 1}]:
            with self.assertRaises(ValueError):
                compatibility(manifest)
        for op, field, good, bad in [('tools.call', 'directTools', 'tool.read', '../tool'),
                                     ('secrets.use', 'domains', 'api.example.org', '127.0.0.1')]:
            manifest = self.worker('project', 'background.host.' + op)
            compatibility(manifest | {'limits': {field: [good]}})
            for value in [None, [], [bad], good, [good, good], ['*']]:
                with self.subTest(op=op, value=value), self.assertRaises(ValueError):
                    compatibility(manifest | {'limits': {field: value}})

    def test_panel_and_worker_grants_are_independent(self):
        project = self.worker('project', 'background.host.setUiItems', 'background.host.patchUiItems',
                              'background.host.removeUiItems', 'background.host.clearUiItems')
        contribution = {'type': 'ui', 'scope': 'project', 'action': {'type': 'runWorker'}}
        with self.assertRaisesRegex(ValueError, 'receiveUiAction'):
            compatibility(project | {'contributions': [contribution]})
        compatibility(self.worker('project', 'background.host.receiveUiAction') | {'contributions': [contribution]})
        for manifest, capability, local in [(project, 'background.run', True), (project, 'desktop.receiveUiAction', True),
                                             (project, 'desktop.runtime.start', True),
                                             (project, 'desktop.runtime.projectStatus', False),
                                             (self.worker('startup'), 'desktop.runtime.bindProject', True)]:
            with self.subTest(capability=capability), self.assertRaises(ValueError):
                compatibility(manifest, {'actions': {'test': {'capability': capability, 'localOnly': local}}})
        panel = {'actions': {'test': {'capability': 'desktop.runtime.bindProject', 'localOnly': True}}}
        self.assertEqual(compatibility(project, panel)['panelCapabilities'], ['desktop.runtime.bindProject'])

    def test_background_source_must_match_manifest(self):
        project = self.worker('project', 'background.host.tasks.status')
        with tempfile.TemporaryDirectory() as tmp:
            root = Path(tmp)
            folder = root / 'background'
            folder.mkdir()
            script = folder / 'project.js'
            with self.assertRaises(ValueError):
                pack(root, project, None, root, None)
            for data in [b'', b' \n\t', b'\xff', b'a\0b', b'x' * (256 * 1024 + 1)]:
                script.write_bytes(data)
                with self.subTest(size=len(data)), self.assertRaises(ValueError):
                    pack(root, project, None, root, None)
            script.write_bytes(b'valid()')
            for manifest in [self.manifest, self.worker('startup'), self.worker('onDemand', 'background.host.state.get')]:
                with self.assertRaises(ValueError):
                    pack(root, manifest, None, root, None)
            (folder / 'main.js').write_bytes(b'other()')
            with self.assertRaises(ValueError):
                pack(root, project, None, root, None)
            (folder / 'main.js').unlink()
            script.rename(root / 'outside.js')
            script.symlink_to(root / 'outside.js')
            with self.assertRaises(ValueError):
                pack(root, project, None, root, None)
            script.unlink()
            script.write_bytes(b'valid()')
            folder.rename(root / 'other')
            folder.symlink_to(root / 'other', target_is_directory=True)
            with self.assertRaises(ValueError):
                pack(root, project, None, root, None)
            self.assertFalse((root / 'demo-1.0.0.tar').exists())

    def test_archive_rejects_missing_extra_unsafe_and_invalid_scripts(self):
        manifest = self.worker('project', 'background.host.setUiItems')
        script = ('background/project.js', b'valid()')
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'demo.tar'
            for scripts in [[], [script, script], [script, ('background/main.js', b'extra()')],
                            [script, ('Background/other.js', b'x')], [script, ('background/../x', b'x')],
                            [script, *[(f'resources/{i}', b'x') for i in range(511)]],
                            *[[(script[0], data)] for data in [None, b'\xff', b' ', b'x\0', b'x' * (256 * 1024 + 1)]]]:
                with tarfile.open(path, 'w', format=tarfile.USTAR_FORMAT) as archive:
                    for name, data in [('plugin.json', json.dumps(manifest).encode()), *scripts]:
                        entry = tarfile.TarInfo(name)
                        if data is None:
                            entry.type = tarfile.SYMTYPE
                            entry.linkname = 'plugin.json'
                        entry.size = len(data or b'')
                        archive.addfile(entry, io.BytesIO(data))
                with self.assertRaises(ValueError):
                    from_archive(path)

    def test_legacy_archive_without_engines_and_tar_boundaries(self):
        legacy = {'id': 'demo', 'version': '1.0.0', 'schemaVersion': 1, 'name': 'Demo',
                  'contributions': [{'type': 'promptTemplate', 'command': 'demo', 'label': 'Demo', 'text': 'Demo'}]}
        with tempfile.TemporaryDirectory() as tmp:
            path = Path(tmp) / 'demo.tar'
            data = json.dumps(legacy).encode()
            with tarfile.open(path, 'w', format=tarfile.USTAR_FORMAT) as archive:
                entry = tarfile.TarInfo('plugin.json')
                entry.size = len(data)
                archive.addfile(entry, io.BytesIO(data))
            self.assertIsNone(from_archive(path, missing_index=True))
            with self.assertRaisesRegex(ValueError, 'engines.work'):
                from_archive(path)
            original = path.read_bytes()
            for invalid in [original[:-1], original[:1536], original * 2]:
                path.write_bytes(invalid)
                with self.assertRaises(ValueError):
                    from_archive(path, missing_index=True)
            with path.open('r+b') as stream:
                stream.truncate(32 * 1024 * 1024 + 512)
            with self.assertRaisesRegex(ValueError, '32 MiB'):
                from_archive(path, missing_index=True)

    def test_worker_index_cannot_be_omitted_or_altered(self):
        tag = 'demo-v1.0.0-preview'
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            (directory / 'background').mkdir()
            (directory / 'background/project.js').write_bytes(b'valid()')
            manifest = self.worker('project', 'background.host.state.get')
            entry = pack(directory, manifest, None, directory, None)
            for filename, entries in [('plugin-index.json', [entry]), ('plugin-screenshots.json', [])]:
                (directory / filename).write_text(json.dumps({'schemaVersion': 1, 'releaseTag': tag, 'plugins': entries}))
            with self.assertRaisesRegex(ValueError, 'Missing plugin dependency index'):
                verify_index(directory, tag)
            item = compatibility(manifest)
            (directory / INDEX).write_bytes(dependency_index([item], tag))
            self.assertIn(INDEX, verify_index(directory, tag))
            worker = item.pop('background')
            for change in [{}, {'background': dict(worker, activation='startup')},
                           {'background': dict(worker, permissions=['background.run'])}]:
                (directory / INDEX).write_bytes(dependency_index([item | change], tag))
                with self.assertRaisesRegex(ValueError, 'dependency index differs'):
                    verify_index(directory, tag)

    def test_published_requirements_must_match_archive(self):
        tag = 'demo-v1.0.0-preview'
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            entry = pack(directory, self.manifest, None, directory, None)
            item = from_archive(directory / 'demo-1.0.0.tar')
            self.assertEqual(item, compatibility(self.manifest))
            self.assertNotIn('background', item)
            for filename, entries in [('plugin-index.json', [entry]), ('plugin-screenshots.json', [])]:
                (directory / filename).write_text(json.dumps({'schemaVersion': 1, 'releaseTag': tag, 'plugins': entries}))
            self.assertNotIn(INDEX, verify_index(directory, tag))  # Pre-existing releases
            (directory / INDEX).write_bytes(dependency_index([item], tag))
            self.assertIn(INDEX, verify_index(directory, tag))
            item['dependencies'][0]['version'] = '^2'
            (directory / INDEX).write_bytes(dependency_index([item], tag))
            with self.assertRaisesRegex(ValueError, 'dependency index differs'):
                verify_index(directory, tag)


if __name__ == "__main__":
    unittest.main()
