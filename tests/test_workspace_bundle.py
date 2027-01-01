"""Exercise workspace release binding with offline synthetic archives only."""
import json
import hashlib
import random
from pathlib import Path
import shutil
import sys
import tempfile
import unittest
from unittest.mock import patch
import zipfile

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT/'scripts'))
sys.path.insert(0, str(ROOT/'plugins/idea-sidebar'))
from pack import pack
from plugin_dependencies import dependency_index
from release import publish, verify_index
from runtime import digest
from workspace_bundle import build, verify, INDEX, DOCUMENTS


class WorkspaceBundle(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        self.root = Path(tmp.name)
        self.tag = 'sample-v1.2.3-preview'
        self.assets = self.root/'assets'
        self.bundle = self.root/'source'
        self.runtime = self.bundle/'runtime'
        (self.runtime/'web').mkdir(parents=True)
        (self.runtime/'server').write_bytes(b'fixture')
        (self.runtime/'web/index.html').write_bytes(b'fixture page')
        for name in DOCUMENTS:
            (self.bundle/name).write_text(name)
        sha = digest(self.runtime)
        (self.bundle/'runtime.sha256').write_text(sha+'\n')
        panel = self.bundle/'panels'
        panel.mkdir()
        ident = dict(id='sample',version='1.2.3')
        component = dict(**ident, panels=[dict(id='main',slot='inspector.tabs',entry='main.html')],
                         actions={'start':dict(capability='desktop.workspace.launch',localOnly=True)})
        (panel/'component.json').write_text(json.dumps(component))
        spec = json.dumps(dict(platform='macos-aarch64',sha256=sha))
        (panel/'main.html').write_text(f'<script type="application/json">{spec}</script>')
        manifest = dict(**ident,schemaVersion=2,name='Sample',engines={'work':'>=0.1.94, <0.2.0'},
                        contributions=[dict(id='main',slot='inspector.tabs',type='ui',scope='project')])
        requirements = []
        row = pack(self.bundle,manifest,None,self.assets,None,requirements=requirements)
        for name, entries in [('plugin-index.json',[row]), ('plugin-screenshots.json',[])]:
            (self.assets/name).write_text(json.dumps(dict(schemaVersion=1,releaseTag=self.tag,plugins=entries)))
        (self.assets/'plugin-dependencies.json').write_bytes(dependency_index(requirements,self.tag))

    def test_reproducible_zip_and_release_readback(self):
        other = self.root/'other'
        shutil.copytree(self.assets,other)
        original = verify_index(self.assets,self.tag)
        additional = build(self.assets,self.tag,self.bundle)
        self.assertEqual(build(other,self.tag,self.bundle),additional)
        self.assertEqual(verify_index(self.assets,self.tag),original | additional)
        self.assertIn(INDEX,additional)
        with zipfile.ZipFile(next(self.assets.glob('*.zip'))) as archive:
            tar, = (name for name in archive.namelist() if name.endswith('.tar'))
            self.assertEqual(archive.read(tar),(self.assets/'sample-1.2.3.tar').read_bytes())
            self.assertTrue(archive.getinfo(tar.rsplit('/',1)[0]+'/runtime/server').external_attr >> 16 & 0o100)
        with self.assertRaises(FileExistsError):
            build(self.assets,self.tag,self.bundle)
        self.assertEqual(verify(self.assets,self.tag),additional)

    def test_large_members_bind_offsets_lengths_and_digests(self):
        from workspace_bundle import blocks
        path = self.root/'ranges.zip'
        data = random.Random(12).randbytes(5*1024**2)
        with zipfile.ZipFile(path, 'w', compression=zipfile.ZIP_DEFLATED) as archive:
            archive.writestr('asset/short', b'plain')
            archive.writestr('asset/large', data)
        with zipfile.ZipFile(path) as archive:
            ranges = blocks(path, archive.infolist())
            self.assertEqual(len(ranges), 2)
            self.assertEqual(sum(size for _, size, _ in ranges), archive.getinfo('asset/large').compress_size)
        raw = path.read_bytes()
        for offset, size, checksum in ranges:
            self.assertLessEqual(size, 4*1024**2)
            self.assertEqual(hashlib.sha256(raw[offset:offset+size]).hexdigest(), checksum)

    def test_stale_runtime_or_symlink_never_publishes(self):
        path = self.runtime/'server'
        path.write_bytes(b'changed')
        with self.assertRaisesRegex(ValueError,'digest mismatch'):
            build(self.assets,self.tag,self.bundle)
        path.unlink()
        path.symlink_to(self.bundle/'LICENSE')
        with self.assertRaisesRegex(ValueError,'link'):
            build(self.assets,self.tag,self.bundle)
        self.assertFalse((self.assets/INDEX).exists())
        self.assertFalse(list(self.assets.glob('*.zip*')))

    def test_missing_workspace_stops_before_any_external_operation(self):
        with patch('release.find_release') as remote:
            with self.assertRaisesRegex(ValueError,'complete workspace'):
                publish('fixture',self.tag,self.assets)
            remote.assert_not_called()

    def test_tampered_metadata_missing_index_and_duplicate_names(self):
        build(self.assets,self.tag,self.bundle)
        index = self.assets/INDEX
        original = index.read_bytes()
        index.write_bytes(original.replace(b'macos-aarch64', b'linux-aarch64'))
        with self.assertRaisesRegex(ValueError,'index mismatch'):
            verify_index(self.assets,self.tag)
        index.unlink()
        with self.assertRaisesRegex(ValueError,'Missing workspace'):
            verify_index(self.assets,self.tag)
        index.write_bytes(original)
        with zipfile.ZipFile(next(self.assets.glob('*.zip')), 'a') as archive:
            name, = (s for s in archive.namelist() if s.endswith('/server'))
            archive.writestr(name[:-6]+'SERVER', b'collision')
        with self.assertRaisesRegex(ValueError,'Invalid runtime entry'):
            verify_index(self.assets,self.tag)


if __name__ == '__main__':
    unittest.main()
