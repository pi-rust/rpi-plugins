"""Rebuild the official web IDE and pair its verified runtime with the local inspector TAR."""
import argparse
import gzip
import hashlib
import json
import re
from pathlib import Path
import shutil
import subprocess
import sys
import tarfile
import tempfile
import zipfile

from runtime import digest
from go_tools import stage_go
from java_tools import stage_java
from dart_tools import stage_dart

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parents[1] / 'scripts'))
from pack import pack, dependency_index, DEPENDENCY_INDEX

# OpenIDEA v0.1.64. Source tarball from the GitHub API, arm64 gzip from Releases.
REV = '99fed337097be4a73edf4b25b7280c8b8c3fc14c'
SOURCE = '9adc40a34d6e58e8e0393f97e027f10aec58a96943fd3693f20fb3744ec6326c'
SERVER = '4a1f6bf86ff6d2ce34b9a64b53a5539769c2d735002d494edc6c36a6bd88bf83'
PLATFORM = 'macos-aarch64'
# https://github.com/rust-lang/rust-analyzer/releases/tag/2026-12-28
RUST_ANALYZER = '556215a084e400e6deb987b8709af36ccc06813c48188e417806e617a211eb44'
RUST_BINARY = '8fc71d0cf5495cdc5a91bee70517add937c7902f2c5d7bc511d3590712eec047'
# https://github.com/Hessesian/kmp-lsp/releases/tag/v0.28.2
KMP_LSP = 'c519e28921edf957cb098a1680489f1840229ac90dc557b2edc6ff86751852f6'
KMP_BINARY = 'b64a033e6e70089a35c45cf30604fec42211793c2331eabfa95072ee3541f358'
KMP_LICENSE = 'f37d6386bb71399629be79efca0d9fe85fcc3014bc2ae69b400b3e66ae5b8bcf'
NODE_RELEASE = 'node-v24.24.0-darwin-arm64'
# https://nodejs.org/dist/v24.24.0/SHASUMS256.txt
NODE_SHA256 = 'a729e07b7a04780eaf657544ab0a6d6c25a64a06f835cbc4caf50d9fe4126e14'


def checked(path, expected):
    with path.open('rb') as stream:
        if hashlib.file_digest(stream, 'sha256').hexdigest() != expected:
            raise ValueError(f'Unexpected SHA-256 for {path.name}')


def descriptor(checksum):
    spec = dict(platform=PLATFORM, sha256=checksum, credentialPrefix='Access URL with token: ', cookie='openidea_token',
                readyPrefix='OpenIDEA Web IDE listening on ', separateWindow=True, idleSuspend=True,
                arguments=['--web', '--host', '127.0.0.1', '--port', '0', '--no-trust-project', '--token', 'auto',
                           '--home', '{profile}', '--project', '{project}', '--web-dir', '{web}'])
    return '<script type="application/json">' + json.dumps(spec, indent=2) + '</script>\n'


def adapt_client_watchdog(modules):
    # The locked LSP bundles call kill(clientPid, 0) every three seconds.
    # The workspace sandbox forbids signalling other processes, even signal 0.
    # Our wrappers exec Node directly. Compare the parent identity instead
    # and keep the original exit branch for a missing or different parent.
    for name, probe, pid in [
        ('typescript-language-server/lib/cli.mjs', 'process.kill(processId, 0);', 'processId'),
        ('pyright/dist/vendor.js', 'process.kill(e,0)', 'e'),
        ('vscode-languageserver/lib/node/main.js', 'process.kill(processId, 0);', 'processId'),
    ]:
        path = modules / name
        source = path.read_text()
        if source.count(probe) != 2:
            raise ValueError('Review upstream LSP client heartbeat')
        replacement = (f'/* WorkrPi: direct client parent */ if ({pid} <= 1 || process.ppid !== {pid}) '
                       'throw new Error("Client parent changed");')
        path.write_text(source.replace(probe, replacement))


def language_packages(lock):
    # Only the audited, flat npm production tree may enter the runtime.
    packages = []
    for path, meta in lock['packages'].items():
        if not path:
            continue
        if (not re.fullmatch(r'node_modules/(?:@[a-z0-9-]+/)?[a-z0-9-]+', path)
                or not meta.get('resolved', '').startswith('https://registry.npmjs.org/')
                or not re.fullmatch(r'sha512-[A-Za-z0-9+/]{86}==', meta.get('integrity', ''))
                or meta.get('license') not in ('MIT', 'Apache-2.0')):
            raise ValueError('Review language service dependency')
        if not meta.get('optional'):
            packages.append(path)
    return packages


def stage_native(tools, name, archive, archive_sha, binary_sha):
    if archive.is_symlink() or not archive.is_file():
        raise ValueError(f'Invalid archive for {name}')
    checked(archive, archive_sha)
    binary = tools / name
    with gzip.open(archive) as src, binary.open('xb') as dst:
        shutil.copyfileobj(src, dst)
    checked(binary, binary_sha)
    if subprocess.check_output(['lipo', '-archs', binary], text=True).strip() != 'arm64':
        raise ValueError(f'Unexpected {name} architecture')
    subprocess.run(['codesign', '--verify', '--strict', binary], check=True)


def stage_kotlin(tools, archive):
    license_file = HERE/'lsp/LICENSE-kmp-lsp'
    checked(license_file, KMP_LICENSE)
    stage_native(tools, 'kmp-lsp', archive, KMP_LSP, KMP_BINARY)
    shutil.copyfile(license_file, tools/license_file.name)


def stage_rust(tools, archive):
    stage_native(tools, 'rust-analyzer', archive, RUST_ANALYZER, RUST_BINARY)
    for name in ('LICENSE-rust-analyzer-APACHE', 'LICENSE-rust-analyzer-MIT'):
        shutil.copyfile(HERE / 'lsp' / name, tools / name)


def stage_services(runtime, server, node, rust_analyzer, go_sdk, gopls, java_assets, kotlin_lsp, dart_sdk):
    tools = runtime / 'tools'
    tools.mkdir()
    stage_rust(tools, rust_analyzer)
    stage_go(tools, go_sdk, gopls)
    stage_java(tools, java_assets)
    stage_kotlin(tools, kotlin_lsp)
    stage_dart(tools, dart_sdk)
    with gzip.open(server) as stream, (tools / 'openidea-server').open('xb') as dest:
        shutil.copyfileobj(stream, dest)
    with tarfile.open(node, 'r:gz') as archive:
        for name, target in [('bin/node', 'node'), ('LICENSE', 'NODE-LICENSE')]:
            item = archive.getmember(f'{NODE_RELEASE}/{name}')
            if not item.isfile():
                raise ValueError(f'Invalid Node.js archive entry {name}')
            with archive.extractfile(item) as src, (tools / target).open('xb') as dst:
                shutil.copyfileobj(src, dst)
    for executable in ('openidea-server', 'node'):
        subprocess.run(['codesign', '--verify', tools / executable], check=True)
    with tempfile.TemporaryDirectory() as tmp:
        for name in ('package.json', 'package-lock.json'):
            shutil.copyfile(HERE / 'lsp' / name, Path(tmp) / name)
        packages = language_packages(json.loads((Path(tmp) / 'package-lock.json').read_text()))
        subprocess.run(['npm', 'ci', '--ignore-scripts', '--omit=optional', '--no-audit', '--no-fund'],
                       cwd=tmp, check=True)
        for package in packages:
            source = Path(tmp) / package
            if source.is_symlink() or (source / 'node_modules').exists():
                raise ValueError('Review nested language dependency')
            shutil.copytree(source, tools / package, symlinks=True,
                            ignore=shutil.ignore_patterns('*.js.map', '*.mjs.map'))
    shutil.copyfile(HERE / 'lsp/LICENSE-l10n', tools / 'node_modules/@vscode/l10n/LICENSE')
    for name in ('LICENSE-libpg_query', 'LICENSE-PostgreSQL'):
        shutil.copyfile(HERE / 'lsp' / name, tools / 'node_modules/libpg-query' / name)
    for name in ('web-language.cjs', 'postgres-language.cjs'):
        shutil.copyfile(HERE / 'src' / name, tools / name)
    adapt_client_watchdog(tools / 'node_modules')
    shutil.copyfile(HERE / 'src/language-lifetime.cjs', tools / 'language-lifetime.cjs')
    for command in ('typescript-language-server', 'pyright-langserver', 'vscode-html-language-server',
                    'vscode-css-language-server', 'vscode-json-language-server', 'workrpi-postgresql'):
        shutil.copyfile(HERE / 'src/language-server.sh', tools / command)
    shutil.copyfile(HERE / 'src/launcher.sh', runtime / 'server')
    (runtime / 'server').chmod(0o500)


def adapt_editor(tree):
    """Use the server's checked save for ordinary documents even on Cmd+S."""
    src = tree / 'src'
    for name in ('workrpi.ts', 'workrpiPaths.ts', 'workrpiConflict.ts', 'workrpiReview.ts', 'workrpiDraft.ts', 'workrpiSave.ts', 'workrpiRecovery.ts', 'workrpiDisplay.ts', 'workrpiPresentation.ts', 'workrpiSplit.ts', 'workrpiCache.ts', 'workrpiPages.ts'):
        shutil.copyfile(HERE / 'src' / name, src / name)
    # The Web bridge supplies __TAURI_INTERNALS__ for IPC. It does not have a
    # native Tauri WebView. Use CSS for rendering and the isolated service for settings.
    appearance = src / 'features/settings/appearanceRuntime.ts'
    code = appearance.read_text()
    start, end = 'function applyZoom(', 'let lastSmoothScrolling'
    if code.count(start) != 1 or code.count(end) != 1:
        raise ValueError('Review upstream workspace zoom integration')
    block = code[code.index(start):code.index(end)]
    if block.count('isTauri()') != 2 or 'isWebMode()' in block:
        raise ValueError('Review upstream workspace zoom integration')
    code = code.replace(block, block.replace('isTauri()', '(isTauri() && !isWebMode())'))
    appearance.write_text('import { isWebMode } from "@/platform/webBridge";\n' + code)
    ipc = src / 'platform/ipc.ts'
    text = ipc.read_text()
    imp = 'import { commands, type IdeError,'
    exp = 'export { commands };'
    if text.count(imp) != 1 or text.count(exp) != 1:
        raise ValueError('Review upstream document save integration')
    text = text.replace(imp, 'import { commands as upstream, type IdeError,')
    ipc.write_text(text.replace(exp, """export const commands: typeof upstream = {
  ...upstream,
  async docSave(doc) {
    const result = await upstream.docAutosave(doc);
    if (result.status === 'error') return result;
    if (result.data === true) return {status:'ok', data:null};
    const zh = document.documentElement.lang.startsWith('zh');
    return {status:'error', error:{kind:'io', message:zh
      ? '文件已被外部修改或删除。保存已停止，编辑内容仍在。'
      : 'File changed or deleted outside the editor. Save stopped. Your edits are still open.'}};
  },
};"""))
    ctrl = src / 'editor/core/controller.ts'
    text = ctrl.read_text()
    # Account for both the window blur and CodeMirror's deferred per-document
    # blur when AppKit reparents the same native view, including Diff editors.
    blur = src / 'editor/core/saveOnBlur.ts'
    focus = blur.read_text()
    entry = 'export function saveOnBlur(hasFocus: () => boolean, save: () => void): () => void {'
    hook = '    const onWindowBlur = () => {\n'
    if focus.count(entry) != 1 or text.count(hook) != 1:
        raise ValueError('Review upstream focus-loss save handling')
    blur.write_text('import { movingWorkspace } from "@/workrpiPresentation";\n' + focus.replace(
        entry, entry + """
  if (movingWorkspace()) return () => {};
  const commit=save;
  save=()=>{if (!movingWorkspace()) commit();};"""))
    text = 'import { movingWorkspace } from "@/workrpiPresentation";\n' + text.replace(
        hook, hook + '      if (movingWorkspace()) return;\n')
    start = '  /**\n   * A file changed on disk while its buffer had unsaved changes'
    end = '  async reloadFromDisk(paths: string[])'
    if text.count(start) != 1 or text.count(end) != 1 or text.index(start) >= text.index(end):
        raise ValueError('Review upstream conflict notification integration')
    mapping = 'private diskConflicts = new Map<string, { doc: DocId }>();'
    watch = '    if (this.manager.backend.onDiskConflict)'
    if text.count(mapping) != 1 or text.count(watch) != 1:
        raise ValueError('Review upstream conflict lifecycle')
    text = text.replace(mapping, 'private diskConflicts = new Map<string, ReturnType<typeof diskConflict>>();')
    text = text.replace(watch, '''    this.manager.workrpiConflict = (doc, path, deleted) => this.onDiskConflict(doc, path, deleted);
    this.disposers.push(conflictMenu(path => this.diskConflicts.get(path)));
    this.disposers.push(bindGroups(()=>useTabs.getState()));
    this.disposers.push(installRecovery(path=>this.manager.get(path),text=>this.workrpiCopy(text)));
''' + watch)
    ctrl.write_text('import { conflictMenu, diskConflict } from "@/workrpiConflict";\nimport { installRecovery } from "@/workrpiRecovery";\nimport { bindGroups } from "@/workrpiSplit";\n' + text[:text.index(start)] + """  private onDiskConflict(doc: DocId, path: string, deleted: boolean) {
    const conflict = diskConflict(doc, path, deleted, () => {
      const model = this.manager.get(path);
      return model && model.sync.idle && model.getMeta().doc === doc && this.diskConflicts.get(path) === conflict
        ? model.sync.localText : null;
    }, () => this.manager.get(path)?.workrpiBase(), text=>this.workrpiCopy(text));
    this.diskConflicts.set(path, conflict);
  }
  private async workrpiCopy(text:string) {
      const options = {focus:true};
      const generation = this.openingGeneration(options);
      await this.projectTransition;
      this.checkOpening(generation);
      const info = await this.manager.backend.openUntitled(null);
      this.checkOpening(generation);
      const copy = this.manager.adopt(info);
      await this.admitInput(untitledInput(info.path), options, generation);
      const slot = copy.primarySlot();
      if (!slot || copy.closed || copy.sync.localText.length || copy.getMeta().dirty || copy.path!==info.path)
        throw new Error('Unavailable untitled editor');
      slot.dispatchLocal({changes:{from:0, insert:text}});
  }
""" + text[text.index(end):])


def adapt_pages(tree):
    viewer = tree / 'src/features/viewers/HexViewer.tsx'
    code = viewer.read_text()
    start = '  const load = useCallback('
    end = '  const reveal = (offset: number) => {'
    marker = '  const requested = useRef(new Set<number>());'
    if (any(code.count(key) != 1 for key in (start, end, marker, 'commands.fsReadRange(path, page * PAGE_SIZE, PAGE_SIZE)'))
            or code.index(start) >= code.index(end)):
        raise ValueError('Review upstream hex viewer paging')
    code = code[:code.index(start)] + """  useLayoutEffect(() => {
    const reader = new ViewPages(PAGE_SIZE,
      (offset,len)=>call(commands.fsReadRange(path,offset,len)),
      (loaded,total)=>{setPages(loaded);setTotal(total);},
      ()=>{setPages(new Map());setError(document.documentElement.lang.startsWith('zh')
        ? '无法读取或文件大小变化，请重新打开。' : 'Read failed or file size changed. Reopen the file.');});
    requested.current=reader;
    setPages(new Map());setError(null);setTotal(data?.size??0);
    const off=onIdeEvent("fsChanged",event=>reader.changed(path,event));
    return ()=>{off();reader.close();requested.current=null;};
  },[tabKey,path,data?.size]);
  useEffect(()=>{requested.current?.show(rows ? pagesForRows(vp.first,last) : [0]);},[tabKey,path,data?.size,rows,vp.first,last]);

""" + code[code.index(end):]
    code = code.replace(marker,'  const requested = useRef<ViewPages | null>(null);')
    for unused in ['  useCallback,\n','  decodeBase64,\n','import { loadError } from "./loadError";\n']:
        code = code.replace(unused,'')
    viewer.write_text('import { onIdeEvent } from "@/platform/ipc";\nimport { ViewPages } from "@/workrpiPages";\n'+code)


def adapt_cache(tree):
    slot = tree / 'src/editor/core/model/slot.ts'
    original = slot.read_text()
    limit = 'const KEPT_VIEWS = 8;'
    eviction = 'if (keptSlots.length > KEPT_VIEWS) keptSlots.shift()!.release();'
    if original.count(limit) != 1 or original.count(eviction) != 1:
        raise ValueError('Review upstream detached editor view cache')
    updated = original.replace(limit, '').replace(eviction,
        'while (keptSlots.length > viewBudget()) keptSlots.shift()!.release();')
    slot.write_text('import { viewBudget } from "@/workrpiCache";\n' + updated)


def adapt_saves(tree):
    doc = tree / 'src/editor/core/model/document.ts'
    source = doc.read_text()
    changes = [
        ('const synced = draft ? await this.sync.flushDraft() : await this.sync.whenIdle();',
         'const synced = await this.sync.flushDraft();'),
        ('export class DocModel {', 'export class DocModel {\n  private workrpiDisk = new DiskBaseline();\n  private workrpiWriting = false;\n  workrpiBase() {return this.workrpiDisk.base(this.path);}'),
        ('export class DocumentManager {', 'export class DocumentManager {\n  workrpiConflict?: (doc:DocId, path:string, deleted:boolean)=>void;'),
        ('    this.resultsText = this.sync.localText;\n  }\n\n  getMeta()', '''    this.resultsText = this.sync.localText;
    this.workrpiDisk.capture(this.path, info.encoding, this.sync.localText, info.dirty ? 'dirty' : 'clean');
  }

  getMeta()'''),
        ('  private applyBackendClean() {', '  private applyBackendClean() {\n    if (this.workrpiWriting) return;'),
        ('    this.modified.clear();\n    this.setMeta({ dirty: false });', '''    if (!this.workrpiWriting) this.workrpiDisk.capture(this.path, this.meta.encoding, this.sync.localText);
    this.modified.clear();
    this.setMeta({ dirty: false });'''),
        ('    markedFileOpened(info.path, this.sync.localText);',
         '    this.workrpiDisk.capture(info.path, info.encoding, this.sync.localText);\n    markedFileOpened(info.path, this.sync.localText);'),
        ('    this.moveResults(cs, true);', '''    if (!this.meta.dirty) this.workrpiDisk.capture(this.path, this.meta.encoding, this.sync.localText, 'remote');
    this.moveResults(cs, true);'''),
        ('      const observedDirty = this.backendDirty;', '''      const observedDirty = this.backendDirty;
      const checkedDoc = this.doc, checkedPath = this.path, checkedText = this.sync.localText;
      const checkedMeta = this.meta;
      const reportConflict = () => {
        void (backend.isMissing?.(checkedPath) ?? Promise.resolve(false)).catch(()=>false).then(deleted => {
          if (!this.closed && this.doc===checkedDoc && this.path===checkedPath && this.meta.dirty)
            this.manager.workrpiConflict?.(checkedDoc,checkedPath,deleted);
        });
      };
      const permitted = await this.workrpiDisk.permits(checkedPath, reportConflict);
      if (!permitted || this.closed || !synced || this.meta.readOnly || this.meta.encoding!==checkedMeta.encoding ||
          this.meta.hasBom!==checkedMeta.hasBom || this.meta.lineEnding!==checkedMeta.lineEnding || this.doc !== checkedDoc || this.path !== checkedPath ||
          !this.sync.idle || this.sync.serverVersion !== version || this.sync.localText !== checkedText) {
        if (reason === "auto" || opts?.keepDiskChanges) return false;
        throw new Error(document.documentElement.lang.startsWith('zh')
          ? '文件或编辑内容已变化，已停止保存。请对比磁盘内容。'
          : 'File or buffer changed. Save stopped. Compare the disk version.');
      }'''),
        ('''      if ((reason === "auto" || opts?.keepDiskChanges) && backend.autosave) {
        if (!(await backend.autosave(this.doc))) return false;
      } else await backend.save(this.doc);
      // The reply does not identify what was saved. It only confirms the version
      // we sent if the buffer and the observed backend dirty state haven't moved on.
      if (this.backendDirty === observedDirty && (!observedDirty || observedDirty.version <= version))
        this.markClean(version);''', '''      this.workrpiWriting = true;
      try {
        if ((reason === "auto" || opts?.keepDiskChanges) && backend.autosave) {
          if (!(await backend.autosave(this.doc))) return false;
        } else await backend.save(this.doc);
        if (!await this.workrpiDisk.verify(checkedPath,checkedText,checkedMeta)) {
          this.backendDirty = null;
          reportConflict();
          throw new Error(document.documentElement.lang.startsWith('zh')
            ? '无法确认保存结果。请重新核对磁盘内容。'
            : 'Could not verify the save. Review the file on disk.');
        }
        if (this.closed || this.path!==checkedPath || this.doc!==checkedDoc) return false;
        if (this.backendDirty === observedDirty && (!observedDirty || observedDirty.version <= version))
          this.markClean(version);
        else if (!this.backendDirty?.dirty && this.backendDirty?.version===version) this.markClean(version);
      } finally {
        this.workrpiWriting = false;
      }'''),
    ]
    for marker, replacement in changes:
        if source.count(marker) != 1:
            raise ValueError('Review upstream document model integration')
        source = source.replace(marker, replacement)
    doc.write_text('import { DiskBaseline } from "@/workrpiSave";\n' + source)


def adapt_drafts(tree):
    def extend(relative, helper, replacements):
        source = tree / 'src/features' / relative
        text = source.read_text()
        for marker, addition in replacements:
            if text.count(marker) != 1:
                raise ValueError(f'Review upstream draft integration in {relative}')
            text = text.replace(marker, addition + marker)
        source.write_text(f'import {{ {helper} }} from "@/workrpiDraft";\n' + text)

    extend('project-tree/ProjectView.tsx', 'showDraftDrop', [
        ('    let files: DragSession | null = null;', '    let endDraftDrop: (() => void) | undefined;\n'),
        ('        files = dragSession({\n          type: FILES_DRAG,\n'
         '          payload: dragPaths.join("\\n"),\n          paths: dragPaths,',
         '        endDraftDrop = showDraftDrop(dragPaths);\n'),
        ('      endDrag?.();', '      endDraftDrop?.();\n'),
    ])
    extend('run/TestTreeView.tsx', 'failureItem', [
        ('      if (ids.length === 1 && nodeStatus(node) === "failed" && nodeComparison(node))',
         '      if (ids.length === 1 && !node.children.length && node.own === "failed") items.push(failureItem(node, cwd));\n'),
    ])


def build(source, server, node, rust_analyzer, go_sdk, gopls, java_assets, kotlin_lsp, dart_sdk, output, update):
    checked(source, SOURCE)
    checked(server, SERVER)
    checked(node, NODE_SHA256)
    if output.exists() and any(output.iterdir()):
        raise ValueError('Use an empty output directory')
    runtime = output / 'runtime'
    runtime.mkdir(parents=True)
    with tempfile.TemporaryDirectory() as tmp:
        with tarfile.open(source) as archive:
            archive.extractall(tmp, filter='data')
        tree, = Path(tmp).iterdir()
        if not tree.name.endswith(REV[:7]):
            raise ValueError('Unexpected OpenIDEA revision')
        adapt_editor(tree)
        adapt_drafts(tree)
        adapt_saves(tree)
        adapt_cache(tree)
        adapt_pages(tree)
        with (tree / 'src/main.tsx').open('a') as main:
            main.write("await import('./workrpi');\n")
        diff = tree / 'src/features/vcs/DiffEditor.tsx'
        original = diff.read_text()
        marker = '  const viewMode: DiffMode = single ? "unified" : opts.mode;'
        wrap = '  const softWrap = opts.softWrap;'
        if original.count(marker) != 1 or original.count(wrap) != 1:
            raise ValueError('Review upstream diff mode integration')
        original = original.replace(wrap, '  const softWrap = compact || opts.softWrap;')
        diff.write_text(original.replace(marker, '''  // WorkrPi embedding: preserve user settings when switching between compact and expanded views.
  const compact = useSyncExternalStore(subscribeCompact, compactView);
  const viewMode: DiffMode = single || compact ? "unified" : opts.mode;''') + '''
const compactQuery = window.matchMedia("(max-width: 619px)");
const compactView = () => compactQuery.matches;
function subscribeCompact(listener: () => void) {
  compactQuery.addEventListener("change", listener);
  return () => compactQuery.removeEventListener("change", listener);
}
''')
        for args in [['corepack', 'pnpm', 'install', '--frozen-lockfile', '--ignore-scripts'],
                     ['corepack', 'pnpm', 'exec', 'vite', 'build'], ['node', 'scripts/check-webkit.ts']]:
            subprocess.run(args, cwd=tree, check=True)
        shutil.copytree(tree / 'dist', runtime / 'web')
    stage_services(runtime, server, node, rust_analyzer, go_sdk, gopls, java_assets, kotlin_lsp, dart_sdk)
    checksum = digest(runtime)
    html = HERE / 'panels/main.html'
    if update:
        html.write_text(descriptor(checksum))
    if html.read_text() != descriptor(checksum):
        raise ValueError('Runtime differs from the descriptor. Review before using --update.')
    (output / 'runtime.sha256').write_text(checksum + '\n')
    for name in ('runtime.py', 'LICENSE', 'NOTICE', 'THIRD_PARTY_LICENSES.md', 'README.md', 'README.en.md'):
        shutil.copyfile(HERE / name, output / name)
    # Only the integration build in this checkout exposes the new capability at 0.1.93.
    # Released 0.1.93 installers reject it. Never lower the regular distribution requirement.
    manifest = json.loads((HERE / 'plugin.json').read_text())
    manifest.pop('screenshotCapture')
    manifest['engines']['work'] = '>=0.1.93, <0.2.0'
    indexed = []
    pack(HERE, manifest, None, output, PLATFORM, requirements=indexed)
    (output / DEPENDENCY_INDEX).write_bytes(dependency_index(indexed))
    bundle(output)


def bundle(output):
    # Keep development records outside the desktop distribution contract.
    allowed = {'runtime', 'runtime.sha256', 'runtime.py', 'LICENSE', 'NOTICE', 'THIRD_PARTY_LICENSES.md',
               'README.md', 'README.en.md', DEPENDENCY_INDEX}
    tar, = output.glob('*-local.tar')
    if {p.name for p in output.iterdir()} != allowed | {tar.name, tar.name + '.sha256'}:
        raise ValueError('Unexpected workspace ZIP contents')
    archive = output.parent / (output.name + '.zip')
    with zipfile.ZipFile(archive, 'x', compression=zipfile.ZIP_DEFLATED) as zipped:
        for path in sorted(output.rglob('*')):
            if path.is_file():
                zipped.write(path, path.relative_to(output.parent))
    with archive.open('rb') as stream:
        sha = hashlib.file_digest(stream, 'sha256').hexdigest()
    archive.with_suffix('.zip.sha256').write_text(f'{sha}  {archive.name}\n')


if __name__ == '__main__':
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--source', type=Path, required=True)
    parser.add_argument('--server', type=Path, required=True)
    parser.add_argument('--node', type=Path, required=True)
    parser.add_argument('--rust-analyzer', type=Path, required=True)
    parser.add_argument('--go-sdk', type=Path, required=True)
    parser.add_argument('--dart-sdk', type=Path, required=True)
    parser.add_argument('--kotlin-lsp', type=Path, required=True)
    parser.add_argument('--java-assets', type=Path, required=True)
    parser.add_argument('--gopls', type=Path, required=True)
    parser.add_argument('--out', type=Path, required=True)
    parser.add_argument('--update', action='store_true', help='Regenerate the digest-bound panel entry')
    args = parser.parse_args()
    build(args.source, args.server, args.node, args.rust_analyzer, args.go_sdk, args.gopls, args.java_assets, args.kotlin_lsp, args.dart_sdk, args.out, args.update)
