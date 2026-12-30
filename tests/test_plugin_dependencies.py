"""Offline tests for compatibility declarations and published metadata."""
import json
from pathlib import Path
import sys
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

    def test_published_requirements_must_match_archive(self):
        tag = 'demo-v1.0.0-preview'
        with tempfile.TemporaryDirectory() as tmp:
            directory = Path(tmp)
            entry = pack(directory, self.manifest, None, directory, None)
            item = from_archive(directory / 'demo-1.0.0.tar')
            self.assertEqual(item, compatibility(self.manifest))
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
