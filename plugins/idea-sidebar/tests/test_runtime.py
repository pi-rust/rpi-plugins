"""Offline install and integrity tests. Only synthetic data in private directories."""
from pathlib import Path
import sys
import json
import zipfile
import subprocess
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from runtime import digest, install
from build_runtime import stage_rust, language_packages, adapt_client_watchdog, adapt_pages, adapt_cache, adapt_drafts, adapt_editor, adapt_saves, bundle


class Runtime(unittest.TestCase):
    def setUp(self):
        tmp = tempfile.TemporaryDirectory()
        self.addCleanup(tmp.cleanup)
        root = Path(tmp.name)
        self.home = root / 'config'
        self.src = root / 'release'
        (self.src / 'web').mkdir(parents=True)
        (self.src / 'server').write_bytes(b'executable')
        (self.src / 'web/index.html').write_bytes(b'web')
        self.sha = digest(self.src)

    def test_release_channel_is_bound_to_the_dependency_index(self):
        from distribution import PLUGIN, verify_tar, market_tag
        from build_runtime import pack, dependency_index, DEPENDENCY_INDEX
        manifest = json.loads((PLUGIN/'plugin.json').read_text())
        panel = json.loads((PLUGIN/'panels/component.json').read_text())
        html = (PLUGIN/'panels/main.html').read_bytes()
        entries = []
        pack(PLUGIN, {k:v for k,v in manifest.items() if k!='screenshotCapture'}, None,
             self.src, None, requirements=entries)
        tar, = self.src.glob('*.tar')
        for preview in [True, False]:
            tag = market_tag(manifest, preview)
            self.assertEqual(tag.endswith('-preview'), preview)
            (self.src/DEPENDENCY_INDEX).write_bytes(dependency_index(entries, tag))
            verify_tar(tar, manifest, panel, html, False, preview=preview)
            with self.assertRaisesRegex(ValueError, 'Dependency index mismatch'):
                verify_tar(tar, manifest, panel, html, False, preview=not preview)

    def test_market_documents_must_match_the_reviewed_sources(self):
        from distribution import MARKET_DOCS, PLUGIN, verify_market_documents
        for altered in (None, 'README.en.md', 'NOTICE'):
            path = self.src/f'{altered}.zip'
            with zipfile.ZipFile(path,'x') as archive:
                for name in MARKET_DOCS:
                    data = (PLUGIN/name).read_bytes()
                    archive.writestr('fixture/'+name, data if name != altered else b'x'+data[1:])
            if altered:
                with self.assertRaisesRegex(ValueError,'Market document mismatch'):
                    verify_market_documents(path,'fixture')
            else:
                verify_market_documents(path,'fixture')

    def test_packaged_desktop_fixture_requires_matching_changelog_version(self):
        import plistlib
        from registration import check_desktop_version
        app = self.src/'Fixture.app/Contents'
        binary = app/'MacOS/WorkrPi'
        binary.parent.mkdir(parents=True)
        manifest = self.src/'apps/work-desktop/Cargo.toml'
        manifest.parent.mkdir(parents=True)
        manifest.write_text('[package]\nversion = "0.1.94"\n')
        check_desktop_version(self.src/'debug/work-desktop',self.src)
        for version in ['0.1.94','0.1.93','']:
            (app/'Info.plist').write_bytes(plistlib.dumps({'CFBundleShortVersionString':version}))
            if version=='0.1.94':
                check_desktop_version(binary,self.src)
            else:
                with self.assertRaisesRegex(ValueError,'RPI_WORK'):
                    check_desktop_version(binary,self.src)

    def test_market_registration_refuses_replaced_entries_before_host_start(self):
        import hashlib
        from unittest.mock import patch
        from registration import Candidate, ZipReview
        archive = self.src/'bundle.zip'
        archive.write_bytes(b'approved')
        approved = hashlib.sha256(archive.read_bytes()).hexdigest()
        check = ZipReview(archive, check_progress=True, expected=approved)
        for name in ('original','altered'):
            project = self.src/name
            project.mkdir()
            if name == 'original':
                check.prepare(project)
                self.assertEqual((project/'workspace.zip').read_bytes(), b'approved')
            else:
                archive.write_bytes(b'replaced')
                with self.assertRaisesRegex(ValueError, 'ZIP changed'):
                    check.prepare(project)
        candidate = Candidate(self.src, preview_only=True, market=(self.src/'entry.tar',approved))
        with patch('registration.inspect', return_value=({}, [], '0'*64)):
            with self.assertRaisesRegex(ValueError, 'TAR changed'):
                candidate.inspect('idea-sidebar')

    def test_local_archive_preview_never_reports_idle_or_installs_before_approval(self):
        from registration import ZipReview
        from contextlib import redirect_stdout
        import io
        check=ZipReview(self.src/'fixture.zip',check_progress=True)
        check.config=self.home
        check.runtime_writes=False
        idle={'pending':False,'form_open':False}
        loading={'pending':True,'form_open':False}
        ready={'pending':False,'form_open':True}
        start=[idle,{'status':'preparing_trust_preview'}]
        with redirect_stdout(io.StringIO()):
            check.results=[*start,loading,ready]
            check.verify()
            for failed in ([idle,ready],[loading,loading],[loading,idle]):
                check.results=[*start,*failed]
                with self.assertRaises(AssertionError):
                    check.verify()
            check.results=[*start,loading,ready]
            check.runtime_writes=True
            with self.assertRaises(AssertionError):
                check.verify()
            check.runtime_writes=False
            (self.home/'workspace-runtimes').mkdir(parents=True)
            with self.assertRaises(AssertionError):
                check.verify()

    def test_rust_library_fixture_rejects_missing_linked_wrong_size_and_bad_digest(self):
        import rust_fixture
        archive=self.src/'rust-src.tar.xz'
        link=self.src/'link.tar.xz'
        link.symlink_to(archive)
        for candidate in (archive,link):
            with self.assertRaisesRegex(ValueError,'Rust 1.101.0'):
                rust_fixture.prepare(self.home,candidate)
        archive.write_bytes(b'unverified')
        with self.assertRaisesRegex(ValueError,'Rust 1.101.0'):
            rust_fixture.prepare(self.home,archive)
        with archive.open('wb') as out:
            out.truncate(6031636)
        with self.assertRaisesRegex(ValueError,'Rust 1.101.0'):
            rust_fixture.prepare(self.home,link)
        with self.assertRaisesRegex(ValueError,'digest'):
            rust_fixture.prepare(self.home,archive)
        self.assertFalse((self.home/'rust-sources').exists())

    def test_flutter_source_fixture_excludes_paths_and_rejects_unverified_inputs(self):
        from flutter_fixture import selected, checked
        for path in ('lib/widgets.dart', 'lib/src/text.dart', 'lib/_embedder.yaml', 'pubspec.yaml'):
            self.assertTrue(selected(path))
        for path in ('/lib/file.dart','lib/../root.dart','lib/.hidden/name.dart','lib/C:/file.dart',
                     'lib/file.exe','bin/flutter','lib//foo.dart','lib/x\\outside.dart'):
            self.assertFalse(selected(path))
        archive=self.src/'bad.zip'
        archive.write_bytes(b'bad')
        with self.assertRaisesRegex(ValueError,'Unexpected fixture digest'):
            checked(archive, '0'*64)
        link = self.src/'link.zip'
        link.symlink_to(archive)
        with self.assertRaisesRegex(ValueError,'ordinary fixture'):
            checked(link,'0'*64)

    def test_flutter_embedder_requires_local_complete_dart_sources(self):
        from flutter_fixture import check_embedder
        mapping = self.src/'_embedder.yaml'
        for name in ('core', 'ui'):
            (self.src/f'{name}.dart').touch()
        base = 'embedded_libs:\n  "dart:core": "core.dart"\n'
        ui = '  "dart:ui": "ui.dart"\n'
        mapping.write_text(base + ui)
        check_embedder(self.src)
        for extra in ('', ui+ui, '  "dart:ui": "../ui.dart"', '  "dart:ui": "/ui.dart"',
                      '  "dart:ui": "missing.dart"', '  "dart:ui": "https://invalid/ui.dart"'):
            mapping.write_text(base + extra)
            with self.assertRaisesRegex(ValueError, 'embedder mapping'):
                check_embedder(self.src)

    def test_flutter_sdk_and_hosted_archive_mismatch_stop_before_project_setup(self):
        from unittest.mock import patch
        import hashlib
        import flutter_fixture as flutter
        archive=self.src/flutter.SDK
        with zipfile.ZipFile(archive, 'w'):
            pass
        name, (version, _) = next(iter(flutter.PACKAGES.items()))
        (self.src/f'{name}-{version}.tar.gz').write_bytes(b'unverified')
        for index, digest in enumerate((flutter.SHA, hashlib.sha256(archive.read_bytes()).hexdigest())):
            project=self.home/f'project{index}'
            project.mkdir(parents=True)
            with patch.object(flutter, 'SHA', digest), self.assertRaisesRegex(ValueError, 'Unexpected fixture digest'):
                flutter.prepare(project, self.src)
            self.assertFalse((project/'.dart_tool').exists())
            self.assertFalse((project/'pubspec.yaml').exists())

    def test_historical_watchdog_requires_the_independent_tar_pin_and_matching_runtime(self):
        import io
        import hashlib
        import tarfile
        from distribution import checked_runtime, descriptor
        bundle = self.src.parent
        runtime = self.src.rename(bundle / 'runtime')
        archive = bundle / 'fixture-local.tar'
        with tarfile.open(archive, 'w') as tar:
            item = tarfile.TarInfo('panels/main.html')
            data = descriptor(self.sha).encode()
            item.size = len(data)
            tar.addfile(item, io.BytesIO(data))
        pin = hashlib.sha256(archive.read_bytes()).hexdigest()
        self.assertEqual(checked_runtime(bundle, pin), runtime)
        with self.assertRaises(ValueError):
            checked_runtime(bundle)
        with self.assertRaises(ValueError):
            checked_runtime(bundle, '0'*64)
        (runtime/'server').write_bytes(b'changed')
        with self.assertRaises(ValueError):
            checked_runtime(bundle, pin)
        (runtime/'server').write_bytes(b'executable')
        with archive.open('ab') as out:
            out.write(b'changed')
        with self.assertRaises(ValueError):
            checked_runtime(bundle, pin)

    def test_exit_watch_observes_late_children_without_extending_deadline(self):
        from mac import remaining_children
        for exits in (0.8, 20):
            elapsed = [0.0]
            def wait(seconds):
                elapsed[0] += seconds
            def scan():
                return {17: 'fixture'} if 0.2 <= elapsed[0] < exits else {}
            result = remaining_children(scan, lambda: elapsed[0], wait)
            if exits == 20:
                self.assertEqual(result, {17: 'fixture'})
                self.assertEqual(elapsed[0], 7)
            else:
                self.assertEqual(result, {})
                self.assertGreaterEqual(elapsed[0], exits + 1)
                self.assertLess(elapsed[0], 7)

    def test_reinstall_and_remove(self):
        dest = install(self.src, self.sha, self.home)
        self.assertEqual(dest, install(self.src, self.sha, self.home))
        self.assertEqual(digest(dest), self.sha)
        install(self.src, self.sha, self.home, remove=True)
        self.assertFalse(dest.exists())
        self.assertTrue(self.src.exists())

    def test_tampering_blocks_overwrite_and_removal(self):
        dest = install(self.src, self.sha, self.home)
        (dest / 'web/index.html').write_text('modified')
        for remove in [True, False]:
            with self.assertRaises(ValueError):
                install(self.src, self.sha, self.home, remove)
            self.assertEqual((dest / 'web/index.html').read_text(), 'modified')

    def test_language_runtime_is_digest_bound(self):
        tools = self.src / 'tools'
        tools.mkdir()
        (tools / 'node').write_bytes(b'local node fixture')
        (tools / 'language-lifetime.cjs').write_bytes(b'parent guard')
        expected = digest(self.src)
        (tools / 'node').write_bytes(b'other binary')
        with self.assertRaises(ValueError):
            install(self.src, expected, self.home)
        self.assertFalse(self.home.exists())

    def test_approved_flat_language_tree_only(self):
        lock = json.loads((Path(__file__).resolve().parents[1]/'lsp/package-lock.json').read_text())
        packages = language_packages(lock)
        self.assertEqual(len(packages), 16)
        self.assertIn('node_modules/libpg-query', packages)
        self.assertIn('node_modules/@vscode/l10n', packages)
        self.assertNotIn('node_modules/fsevents', packages)
        entry = 'node_modules/vscode-languageserver'
        meta = lock['packages'][entry]
        for path, change in [('node_modules/../bad', {}), ('node_modules/a/node_modules/b', {}),
                             (entry, {'resolved':'https://example.invalid/bad.tgz'}),
                             (entry, {'license':'unknown'}), (entry, {'integrity':'sha512-invalid'})]:
            with self.subTest(path=path, change=change), self.assertRaisesRegex(ValueError, 'Review'):
                language_packages({'packages':{path:meta | change}})

    def test_client_watchdog_only_replaces_locked_parent_checks(self):
        modules=self.home/'modules'
        ts=modules/'typescript-language-server/lib/cli.mjs'
        py=modules/'pyright/dist/vendor.js'
        web=modules/'vscode-languageserver/lib/node/main.js'
        for path,probe in [(ts,'process.kill(processId, 0);'),(py,'process.kill(e,0)'),
                           (web,'process.kill(processId, 0);')]:
            path.parent.mkdir(parents=True)
            path.write_text('try{'+probe+'}catch{}')
        with self.assertRaisesRegex(ValueError,'Review upstream'):
            adapt_client_watchdog(modules)
        for path in (ts,py,web):
            path.write_text(path.read_text()*2+'process.kill(other,0)')
        adapt_client_watchdog(modules)
        for path in (ts,py,web):
            self.assertEqual(path.read_text().count('process.ppid'),2)
            self.assertIn('process.kill(other,0)',path.read_text())

    def test_launcher_rejects_missing_payload_and_unknown_command(self):
        scripts = Path(__file__).resolve().parents[1] / 'src'
        env = {'HOME': str(self.src), 'PATH': '/usr/bin:/bin'}
        for name in ['launcher.sh', 'language-server.sh']:
            result = subprocess.run(['/bin/sh', scripts / name], env=env, capture_output=True)
            self.assertNotEqual(result.returncode, 0)
        self.assertFalse((self.src / 'workspace-bin/openidea-server').exists())

    def test_go_sdk_filter_and_checksum(self):
        from go_tools import include, stage_go
        for name in ('src/net/http/client.go', 'src/cmd/vendor/module/LICENSE',
                     'pkg/tool/darwin_arm64/compile', 'bin/go'):
            self.assertTrue(include(name))
        for name in ('/src/file', 'bin/unknown', 'src/../outside', 'src/cmd/go/main.go',
                     'src/net/testdata/read.txt', 'src/net/a_test.go', 'pkg/tool/linux_amd64/compile'):
            self.assertFalse(include(name))
        archive = self.src/'go.tar.gz'
        archive.write_bytes(b'unverified')
        with self.assertRaisesRegex(ValueError, 'Unexpected Go artifact'):
            stage_go(self.src, archive, self.src/'gopls')
        self.assertFalse((self.src/'go').exists())

    def test_go_entry_rejects_arguments_and_foreign_paths_before_staging(self):
        script = Path(__file__).resolve().parents[1]/'src/go-language.sh'
        binary = self.home/'workspace-bin/gopls'
        binary.parent.mkdir(parents=True)
        binary.write_bytes(script.read_bytes())
        env = {'HOME':str(self.home), 'WORKSPACE_LANGUAGE_ROOT':str(self.src/'tools/node_modules')}
        for path, args in [(binary, ['-listen=:0']), (binary, ['serve']), (script, [])]:
            result = subprocess.run(['/bin/sh',path,*args], env=env, capture_output=True)
            self.assertEqual(result.returncode, 64)
        self.assertEqual(list(binary.parent.iterdir()), [binary])

    def test_java_staging_only_accepts_pinned_library_data_and_notices(self):
        from java_tools import include, stage_analyzer, stage_java
        for name in ['lib/modules', 'release', 'legal/java.base/LICENSE', 'legal/jdk.xml.dom/NOTICE.md']:
            self.assertTrue(include(name))
        for name in ['bin/java', 'lib/server/libjvm.dylib', 'legal/../LICENSE', '/release',
                     'lib/../modules', 'legal/java.base/../../file', 'legal/java.base/.env']:
            self.assertFalse(include(name))
        archive=self.src/'java-analyzer-macos-aarch64.gz'
        archive.write_bytes(b'not an analyzer')
        with self.assertRaisesRegex(ValueError,'Unexpected Java SHA-256'):
            stage_analyzer(self.src, self.src)
        with self.assertRaisesRegex(ValueError,'Invalid Java input'):
            stage_java(self.src, self.src)
        self.assertFalse((self.src/'java').exists())

    def test_java_entry_rejects_shared_mode_debugger_and_foreign_paths(self):
        script = Path(__file__).resolve().parents[1]/'src/java-language.sh'
        binary = self.home/'workspace-bin/java-analyzer'
        binary.parent.mkdir(parents=True)
        binary.write_bytes(script.read_bytes())
        env = {'HOME':str(self.home), 'WORKSPACE_LANGUAGE_ROOT':str(self.src/'tools/node_modules')}
        for path, args in [(binary, ['--shared']), (binary, ['dap']), (binary, ['check','.']), (script, [])]:
            result = subprocess.run(['/bin/sh',path,*args], env=env, capture_output=True)
            self.assertEqual(result.returncode, 64)
        self.assertEqual(list(binary.parent.iterdir()), [binary])

    def test_dart_inputs_and_command_are_limited_to_the_language_server(self):
        from dart_tools import include, stage_dart
        for name in ['bin/dartaotruntime','lib/core/int.dart','lib/libraries.json','LICENSE']:
            self.assertTrue(include(name))
        for name in ['bin/dart','bin/dartvm','lib/../file.dart','lib/.env/test.dart','lib/a:b.dart',
                     'lib/dir\\name.dart','lib//y.dart','lib/_internal/vm_platform.dill']:
            self.assertFalse(include(name))
        archive=self.src/'dart-sdk.zip'
        archive.write_bytes(b'unverified')
        with self.assertRaisesRegex(ValueError, 'Unexpected Dart SHA-256'):
            stage_dart(self.src, archive)
        self.assertFalse((self.src/'dart').exists())
        script=Path(__file__).resolve().parents[1]/'src/dart-language.sh'
        binary=self.home/'workspace-bin/workrpi-dart'
        binary.parent.mkdir(parents=True)
        binary.write_bytes(script.read_bytes())
        env={'HOME':str(self.home), 'WORKSPACE_LANGUAGE_ROOT':str(self.src/'tools/node_modules')}
        for args in ([], ['run','program.dart'], ['language-server','--protocol=analyzer'],
                     ['language-server','--protocol=lsp','--diagnostic-port=1234']):
            result=subprocess.run(['/bin/sh',binary,*args],env=env,capture_output=True)
            self.assertEqual(result.returncode,64)
        self.assertEqual(list(binary.parent.iterdir()), [binary])

    def test_kotlin_archive_rejects_links_wrong_digest_and_missing_input_before_staging(self):
        from build_runtime import stage_kotlin
        archive = self.src/'kmp-lsp.gz'
        archive.write_bytes(b'not the reviewed release')
        link = self.src/'link.gz'
        link.symlink_to(archive)
        for candidate in (link,archive,self.src/'absent'):
            with self.assertRaises(ValueError):
                stage_kotlin(self.src, candidate)
            self.assertFalse((self.src/'kmp-lsp').exists())

    def test_rust_archive_mismatch_is_rejected_before_staging(self):
        archive = self.src/'rust-analyzer.gz'
        archive.write_bytes(b'unverified')
        with self.assertRaisesRegex(ValueError, 'Unexpected SHA-256'):
            stage_rust(self.src, archive)
        self.assertFalse((self.src/'rust-analyzer').exists())

    def test_launcher_never_overwrites_settings(self):
        launcher = Path(__file__).resolve().parents[1]/'src/launcher.sh'
        script = self.src/'server'
        script.write_bytes(launcher.read_bytes())
        tools = self.src/'tools'
        tools.mkdir()
        for command in ('openidea-server', 'node', 'rust-analyzer', 'gopls', 'java-analyzer', 'kmp-lsp', 'workrpi-dart', 'typescript-language-server', 'pyright-langserver',
                        'vscode-html-language-server', 'vscode-css-language-server',
                        'vscode-json-language-server', 'workrpi-postgresql'):
            (tools/command).write_text('#!/bin/sh\nexit 0\n')
        for kind in ('existing', 'link', 'empty'):
            profile = self.home/kind
            profile.mkdir(parents=True)
            config = profile/'config'
            if kind == 'link':
                config.symlink_to(self.src/'web')
            if kind != 'empty':
                config.mkdir(exist_ok=True)
                (config/'settings.toml').write_text('preserved')
            result = subprocess.run(['/bin/sh', script], env={'HOME':str(profile),'PATH':'/usr/bin:/bin'},
                                    capture_output=True, cwd=self.src)
            settings = (config/'settings.toml').read_text()
            if kind == 'empty':
                self.assertEqual(result.returncode, 0)
                self.assertIn('[languageServers.workrpi-postgresql]', settings)
                import tomllib
                servers = tomllib.loads(settings)['languageServers']
                self.assertEqual(servers['dart'], {'command':'workrpi-dart','args':['language-server','--protocol=lsp']})
                options = servers['java-analyzer']['initializationOptions']
                self.assertEqual(options, {'downloadSources':False, 'gradle':{'enabled':False},
                                           'maven':{'useCli':False}, 'newFileTemplate':False})
            else:
                self.assertNotEqual(result.returncode, 0)
                self.assertEqual(settings, 'preserved')

    def test_editor_adapter_requires_review_after_upstream_changes(self):
        # Each build runs on an extracted, disposable tree, never on the IDE checkout.
        tree = self.home / 'upstream'
        ipc = tree / 'src/platform/ipc.ts'
        ctrl = tree / 'src/editor/core/controller.ts'
        ipc.parent.mkdir(parents=True)
        ctrl.parent.mkdir(parents=True)
        appearance = tree / 'src/features/settings/appearanceRuntime.ts'
        appearance.parent.mkdir(parents=True)
        blur = ctrl.parent / 'saveOnBlur.ts'
        zoom = 'function applyZoom() { if (isTauri()) return; if (isTauri()) return; }\nlet lastSmoothScrolling;'
        handler = 'export function saveOnBlur(hasFocus: () => boolean, save: () => void): () => void { }'
        original = 'import { commands, type IdeError, type DocId } from "@/bindings";\nexport { commands };'
        controller = ('    const onWindowBlur = () => {\n    };\n'
                      'private diskConflicts = new Map<string, { doc: DocId }>();\n'
                      '    if (this.manager.backend.onDiskConflict)\n'
                      '  /**\n   * A file changed on disk while its buffer had unsaved changes */\n'
                      '  private onDiskConflict() {}\n  async reloadFromDisk(paths: string[]) {}')
        for remove in ('export { commands };', 'private diskConflicts', 'async reloadFromDisk',
                       'function applyZoom', 'isTauri()', 'function saveOnBlur', 'const onWindowBlur'):
            with self.subTest(remove=remove):
                appearance.write_text(zoom.replace(remove, 'upstream changed'))
                blur.write_text(handler.replace(remove, 'upstream changed'))
                ipc.write_text(original.replace(remove, 'upstream changed'))
                ctrl.write_text(controller.replace(remove, 'upstream changed'))
                with self.assertRaisesRegex(ValueError, 'Review upstream'):
                    adapt_editor(tree)
        appearance.write_text(zoom)
        blur.write_text(handler)
        ipc.write_text(original)
        ctrl.write_text(controller)
        adapt_editor(tree)
        self.assertEqual(appearance.read_text().count('!isWebMode()'), 2)
        self.assertIn('if (movingWorkspace()) return;', ctrl.read_text())
        self.assertIn('if (movingWorkspace()) return () => {};', blur.read_text())
        self.assertIn('await upstream.docAutosave(doc)', ipc.read_text())
        self.assertNotIn('upstream.docSave(doc)', ipc.read_text())
        self.assertIn('this.diskConflicts.get(path) === conflict', ctrl.read_text())
        self.assertIn('this.disposers.push(conflictMenu(', ctrl.read_text())
        with self.assertRaisesRegex(ValueError, 'Review upstream'):
            adapt_editor(tree)

    def test_paging_adapter_detects_changed_reader(self):
        tree = self.home / 'upstream'
        viewer = tree / 'src/features/viewers/HexViewer.tsx'
        viewer.parent.mkdir(parents=True)
        sample = ('  const requested = useRef(new Set<number>());\n'
                  '  const load = useCallback(\n'
                  'commands.fsReadRange(path, page * PAGE_SIZE, PAGE_SIZE)\n'
                  '  const reveal = (offset: number) => {')
        for source in [sample.replace('fsReadRange', 'fsRead'), sample * 2]:
            viewer.write_text(source)
            with self.assertRaisesRegex(ValueError, 'Review upstream'):
                adapt_pages(tree)
            self.assertEqual(viewer.read_text(), source)
        viewer.write_text(sample)
        adapt_pages(tree)
        self.assertIn('new ViewPages(PAGE_SIZE',viewer.read_text())
        self.assertIn('onIdeEvent("fsChanged",event=>reader.changed(path,event))',viewer.read_text())
        self.assertIn('off();reader.close()',viewer.read_text())

    def test_cache_adapter_verifies_the_upstream_eviction_policy(self):
        tree = self.home / 'upstream'
        slot = tree / 'src/editor/core/model/slot.ts'
        slot.parent.mkdir(parents=True)
        original = 'const KEPT_VIEWS = 8;\nif (keptSlots.length > KEPT_VIEWS) keptSlots.shift()!.release();'
        for text in [original.replace('8', '12'), original.replace('shift', 'pop'), original * 2]:
            slot.write_text(text)
            with self.assertRaisesRegex(ValueError, 'Review upstream'):
                adapt_cache(tree)
            self.assertEqual(slot.read_text(), text)
        slot.write_text(original)
        adapt_cache(tree)
        self.assertIn('while (keptSlots.length > viewBudget())', slot.read_text())

    def test_save_integration_requires_known_document_model(self):
        tree = self.home / 'upstream'
        model = tree / 'src/editor/core/model/document.ts'
        model.parent.mkdir(parents=True)
        for contents in ['export class DocModel {}', 'const synced = draft ? await this.sync.flushDraft() : await this.sync.whenIdle();' * 2]:
            model.write_text(contents)
            with self.assertRaisesRegex(ValueError, 'Review upstream document model'):
                adapt_saves(tree)
            self.assertEqual(model.read_text(), contents)

    def test_draft_integration_stops_if_upstream_gesture_or_menu_changed(self):
        tree = self.home / 'upstream'
        project = tree / 'src/features/project-tree/ProjectView.tsx'
        tree_view = tree / 'src/features/run/TestTreeView.tsx'
        for source in [project, tree_view]:
            source.parent.mkdir(parents=True)
        sample = ('    let files: DragSession | null = null;\n'
                  '        files = dragSession({\n          type: FILES_DRAG,\n'
                  '          payload: dragPaths.join("\\n"),\n          paths: dragPaths,\n'
                  '      endDrag?.();\n')
        menu = '      if (ids.length === 1 && nodeStatus(node) === "failed" && nodeComparison(node))'
        for gesture, condition in [(sample + sample, menu), (sample, ''), ('', menu),
                                   (sample.replace('paths: dragPaths', 'paths: other'), menu)]:
            project.write_text(gesture)
            tree_view.write_text(condition)
            with self.assertRaisesRegex(ValueError, 'Review upstream draft integration'):
                adapt_drafts(tree)
        project.write_text(sample)
        tree_view.write_text(menu)
        adapt_drafts(tree)
        self.assertIn('endDraftDrop?.()', project.read_text())
        self.assertIn('endDraftDrop = showDraftDrop(dragPaths);\n        files = dragSession({', project.read_text())
        self.assertIn('node.own === "failed"', tree_view.read_text())
        self.assertIn('failureItem(node, cwd)', tree_view.read_text())

    def test_zip_runtime_matches_disk_and_rejects_invalid_entries(self):
        from distribution import runtime_summary
        path = self.src.parent/'bundle.zip'
        for invalid in (None, '../escape', 'a//b', 'link'):
            with zipfile.ZipFile(path, 'w') as archive:
                for file in self.src.rglob('*'):
                    if file.is_file():
                        archive.write(file, 'runtime/'+file.relative_to(self.src).as_posix())
                if invalid:
                    extra = zipfile.ZipInfo('runtime/'+invalid)
                    extra.external_attr = (0o120777 if invalid=='link' else 0o100644) << 16
                    archive.writestr(extra, 'other')
            with zipfile.ZipFile(path) as archive:
                if invalid:
                    with self.assertRaisesRegex(ValueError, 'Invalid runtime entry'):
                        runtime_summary(archive, 'runtime/')
                else:
                    self.assertEqual(runtime_summary(archive, 'runtime/'), (self.sha, 2, 13))

    def test_distribution_rejects_development_files(self):
        output = self.home / 'plugin'
        (output / 'runtime').mkdir(parents=True)
        for name in ['runtime.sha256', 'runtime.py', 'LICENSE', 'NOTICE', 'THIRD_PARTY_LICENSES.md',
                     'README.md', 'README.en.md', 'plugin-dependencies.json', 'demo-local.tar',
                     'demo-local.tar.sha256', 'ROADMAP.md']:
            (output / name).write_text('fixture')
        with self.assertRaisesRegex(ValueError, 'Unexpected workspace ZIP contents'):
            bundle(output)
        self.assertFalse(output.with_suffix('.zip').exists())
        (output / 'ROADMAP.md').unlink()
        bundle(output)
        self.assertTrue(output.with_suffix('.zip').is_file())

    def test_paths_and_links(self):
        with self.assertRaises(ValueError):
            install(self.src, '../', self.home)
        (self.src / 'web/other').symlink_to(self.home)
        with self.assertRaises(ValueError):
            install(self.src, self.sha, self.home)


if __name__ == '__main__':
    unittest.main()
