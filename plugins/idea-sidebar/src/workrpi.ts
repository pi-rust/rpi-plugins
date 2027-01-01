// WorkrPi adapter for the pinned OpenIDEA web build. The native host pulls
// excerpts on a user click. There is no session, send or execution API here.
import { call, commands } from './platform/ipc';
import { EditorView } from '@codemirror/view';
import { activeEditor } from './editor/api';
import { terminalRuntime } from './features/terminal/loader';
import { registerDiffViewerProvider, type DiffViewerHost } from './features/vcs/diffViewerProviders';
import { registerLocalizedActions } from './features/app/locale';
import { promptInput } from './workbench/inputDialogs';
import { diagnosticsFor } from './editor/lsp/diagnostics';
import { installDraftPreview, preparedSelection, takeDroppedPaths } from './workrpiDraft';
import { installIdleRelease, toggleBudget, viewBudget } from './workrpiCache';
import { captureGroups, restoreGroups } from './workrpiSplit';
import { displaySnapshot, restoreDisplay } from './workrpiDisplay';
import { recoveryBuffer, recoveryPreview, closeRecovery } from './workrpiRecovery';
import { activeReview, attachReview, reviewEvent } from './workrpiReview';
import { relative, root, valid } from './workrpiPaths';
import { setLocale, useI18n } from './platform/i18n';
import { maybeEditorService, notifications, registerMenuGroup } from './workbench/contributions';
import { useThemeOverride } from './workbench/theme';
import { applyToolWindowLayout, sanitizeLayoutSnapshot, toolWindowLayoutSnapshot } from './workbench/toolwindows/store';

type Link = {kind: 'file' | 'diff'; path: string; line?: number; follow?: boolean};
type Snapshot = {files:string[]; active:string|null; line:number|null; sizes:unknown; visible:unknown; display?:unknown; split?:unknown};
const bytes = (s: string) => new TextEncoder().encode(s).length;
const MAX_FILES = 16, MAX_DRAFT = 4096, MAX_STATE = 15 * 1024;
let restoring = false, initialized = false, navigation = 0;
function lineNumber(n: unknown): n is number {
  return typeof n==='number' && Number.isSafeInteger(n) && n>0 && n<=0xffffffff;
}
async function open(data: Link, focus=true) {
  const editor = maybeEditorService(), dir = root();
  if (!editor || !dir || !data || !['file','diff'].includes(data.kind) || !valid(data.path)) return;
  const path = `${dir}/${data.path}`, line = lineNumber(data.line) ? data.line-1 : undefined;
  const version = navigation;
  if (data.kind === 'diff') {
    const {openDiff, workingDiffData} = await import('./features/vcs/diffInput');
    if (version===navigation && root()===dir) await openDiff(workingDiffData(path, line), {focus});
  } else {
    await editor.openFile(path, {focus, preview:data.follow===true, selection:line == null ? undefined : {line,col:0}});
  }
}
// Manual navigation wins. Passive navigation is dropped rather than queued
// while restoring, typing, selecting, resolving a dialog or editing a buffer.
let resumeAfter = 0;
function manualInput() {
  resumeAfter = performance.now() + 2000;
  if (restoring) navigation++;
}
window.addEventListener('pointerdown', manualInput, true);
window.addEventListener('keydown', manualInput, true);
window.addEventListener('wheel', manualInput, {capture:true, passive:true});
function dirty() {
  const editor = maybeEditorService();
  return !editor || !!(editor.dirtyDocumentIds?.().length || editor.untitledDirtyDocumentIds?.().length ||
    editor.dirtyCustomDocumentCount?.());
}
window.addEventListener('workrpi-open', e => {
  const request = (e as CustomEvent).detail;
  if (request?.kind === 'recoveryClose') {navigation++;void closeRecovery();return;}
  if (request?.kind === 'recovery') {
    const version=++navigation;
    void recoveryPreview(request,()=>version===navigation && initialized && !restoring && !dirty());
    return;
  }
  if (request?.kind === 'review' || request?.kind === 'reviewClose') {
    const generation = ++navigation;
    void reviewEvent(request,()=>generation===navigation && !dirty() && initialized && !restoring).catch(()=>{
      notifications().notify({group:'workrpi', level:'error', title:zh()?'无法打开改动审核':'Could not open change review'});
    });
    return;
  }
  const link = (e as CustomEvent<Link>).detail;
  if (!link || !valid(link.path)) return;
  if (link.follow !== undefined) {
    if (link.follow !== true || link.kind !== 'file' || document.hidden || restoring || !initialized ||
        performance.now() < resumeAfter || dirty() || link.path.split('/').some(part=>part.startsWith('.')) ||
        (link.line != null && !lineNumber(link.line)) || document.querySelector('[aria-modal="true"]') ||
        document.activeElement?.closest('input,textarea,[data-terminal-session]') ||
        activeEditor()?.view.state.selection.ranges.some(range => !range.empty)) return;
    navigation++;
    void open(link, false).catch(()=>{});
    return;
  }
  manualInput();
  navigation++;
  void open(link).catch(() => {
    notifications().notify({group:'workrpi', level:'error', title:'Could not open the editor window'});
  });
});

// Only restore ordinary local files, display presets and tool geometry. Never start a terminal,
// debug session or task, replay an unsaved buffer or restore an arbitrary URL.
const tools = new Set(['project','structure','bookmarks','find','commit','git','problems','todo']);
function visibleTools(value: unknown) {
  const result: Record<string,string> = {};
  if (value && typeof value === 'object') {
    for (const [slot,id] of Object.entries(value)) {
      if (/^(left|right|bottom)(-split)?$/.test(slot) && typeof id==='string' && tools.has(id)) result[slot]=id;
    }
  }
  return result;
}
function snapshot() {
  const editor=maybeEditorService();
  if (!editor || !root() || !initialized || restoring) return null;
  const paths = [...new Set((editor.openPaths?.() ?? []).map(relative).filter(valid))];
  const active=relative(editor.activePath());
  const cursor=editor.activeCursor();
  const layout=toolWindowLayoutSnapshot();
  const files=paths.filter(p=>p!==active).slice(-(MAX_FILES-1));
  if (active && paths.includes(active)) files.push(active);
  const data: Snapshot = {
    files, active:active && files.includes(active)?active:null,
    line:cursor && active && relative(cursor.path)===active ? cursor.line+1 : null,
    sizes:Object.fromEntries(Object.entries(layout.sizes).map(([key,size])=>[key,Math.round(size)])),
    visible:visibleTools(layout.visible),display:displaySnapshot(),
  };
  data.split=captureGroups(files,data.active);
  let raw=JSON.stringify(data);
  if (bytes(raw)>MAX_STATE && data.split) {delete data.split;raw=JSON.stringify(data)}
  while (bytes(raw)>MAX_STATE && files.length>1) {files.shift();raw=JSON.stringify(data)}
  return bytes(raw)<=MAX_STATE ? raw : null;
}
async function restore(saved: Snapshot) {
  const editor=maybeEditorService(),dir=root(),version=navigation;
  if (!editor || !dir || !saved || !Array.isArray(saved.files) || saved.files.length>MAX_FILES || version || editor.openPaths?.().length) return;
  restoring=true;
  try {
    try {await restoreDisplay(saved.display,()=>navigation===version)} catch {
      if (navigation===version && root()===dir) notifications().notify({level:'warning',
        title:zh()?'部分显示设置无法恢复。':'Some display preferences could not be restored.'});
    }
    if (navigation!==version || root()!==dir) return;
    const layout=sanitizeLayoutSnapshot({sizes:saved.sizes,visible:visibleTools(saved.visible)});
    applyToolWindowLayout({...toolWindowLayoutSnapshot(),sizes:layout.sizes,visible:layout.visible});
    if (await restoreGroups(saved.split,saved.files,saved.active,lineNumber(saved.line)?saved.line:null,
        ()=>navigation===version && !dirty())) return;
    const files=[...new Set(saved.files.filter(valid))];
    for (const path of files.sort((a,b)=>Number(a===saved.active)-Number(b===saved.active))) {
      if (navigation!==version || root()!==dir) return;
      try {await open({kind:'file',path,line:path===saved.active && lineNumber(saved.line)?saved.line:undefined},false)}
      catch { /* A deleted file must not prevent reopening the following tabs. */ }
    }
  } finally {restoring=false}
}
window.addEventListener('workrpi-context',e=>{
  const data=(e as CustomEvent).detail;
  if (!root() || !data || !['zh-CN','en-US'].includes(data.locale) || !['light','dark'].includes(data.theme)) return;
  useThemeOverride.setState({theme:data.theme});
  void setLocale(data.locale);
  if (!initialized) {initialized=true;void restore(data.resume)}
});

// A host click can take focus away from the WebView. Keep the last focused pane
// but never fall back to a previous editor when focus is in the terminal.
let focused: Element | null = null;
document.addEventListener('focusin', e => {
  focused = e.target instanceof Element ? e.target.closest('.cm-editor, [data-terminal-session]') : null;
}, true);
const zh = () => useI18n.getState().locale === 'zh';
function safeExcerpt(text: string) {
  return text.length <= MAX_DRAFT && bytes(text) <= MAX_DRAFT &&
    !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(text);
}
function terminalSelection(pane: Element) {
  const runtime = terminalRuntime();
  const session = runtime?.sessionFromElement(pane);
  if (!session || session !== runtime?.activeSession() || session.host !== pane || session.isSearchSelection) return null;
  const range = session.term.getSelectionPosition();
  if (!range || range.end.y - range.start.y > MAX_DRAFT) return null;
  const text = session.term.getSelection();
  const result = `${zh() ? '终端选区' : 'Terminal selection'}\n${text}`;
  return text.trim() && safeExcerpt(result) ? result : null;
}

// Metadata only. The host validates the path and compares a second response
// after its one-time approval prompt. Layout and draft excerpts are separate.
function editorContext() {
  if (!initialized || restoring || document.hidden || document.querySelector('[aria-modal="true"]')) return null;
  const editor = maybeEditorService();
  const input = editor?.activeInput?.();
  const path = relative(input?.path);
  const active = activeEditor();
  if (!path || bytes(path)>512 || path.split('/').some(part=>part.startsWith('.')) ||
      !editor?.dirtyDocumentIds || input?.kind !== 'file' || !active || active.ctx.path !== input.path) return null;
  const {view,ctx} = active;
  if (!view.dom.isConnected || !view.dom.offsetWidth || view.composing || focused !== view.dom) return null;
  const {selection,doc,readOnly} = view.state;
  if (selection.ranges.length!==1) return null;
  const {head,from,to} = selection.main;
  const caret = doc.lineAt(head);
  const lines = from===to ? null : [doc.lineAt(from).number,doc.lineAt(to-1).number];
  return JSON.stringify({path,line:caret.number,column:head-caret.from+1,selection:lines,
    dirty:editor.dirtyDocumentIds().includes(ctx.doc),readOnly});
}

const diffPanes = new WeakMap<EditorView, {path: string; side: string}>();
function codeSelection(view: EditorView) {
  const input = maybeEditorService()?.activeInput?.();
  const path = relative(input?.path);
  if (!input || !path || !view.dom.isConnected || !view.dom.offsetWidth || view.composing) return null;
  const diff = diffPanes.get(view);
  if (diff) {
    if (input.kind !== 'diff' || diff.path !== input.path) return null;
  } else {
    const active = activeEditor();
    if (input.kind !== 'file' || active?.view !== view || active.ctx.path !== input.path) return null;
  }
  const {doc, selection} = view.state;
  const {from, to} = selection.main;
  if (selection.ranges.length !== 1 || from === to || to - from > MAX_DRAFT) return null;
  const text = view.state.sliceDoc(from, to);
  const first = doc.lineAt(from).number, last = doc.lineAt(to - 1).number;
  const header = `${path} · ${diff ? `Diff (${diff.side}) · ` : ''}L${first}–L${last}`;
  const quote = `${header}\n${text}`;
  return text.trim() && safeExcerpt(quote) ? {doc, selection, first, last, header, quote} : null;
}

// Bind a temporary note to one immutable document and selection. No project
// writes, clipboard, persistent annotations or calls into the host from JS.
type Selection = NonNullable<ReturnType<typeof codeSelection>>;
const newNotes = () => new WeakMap<Selection['selection'], {view: EditorView; at: Selection; text: string}>();
let notes = newNotes();
let editingNote: AbortController | undefined;
window.addEventListener('workrpi-context', event => {
  if ((event as CustomEvent).detail?.resetDraft !== true) return;
  notes = newNotes();
  editingNote?.abort();
  editingNote = undefined;
});
// Leave the default key action to the IME before the dialog sees Enter or Escape.
function protectComposition(label: string, signal: AbortSignal) {
  let composing: EventTarget | null = null;
  const options = {capture:true, signal};
  window.addEventListener('compositionstart', e => {composing=e.target;}, options);
  window.addEventListener('compositionend', () => {composing=null;}, options);
  window.addEventListener('keydown', e => {
    if ((e.key==='Enter' || e.key==='Escape') && e.target instanceof HTMLTextAreaElement &&
        e.target.getAttribute('aria-label')===label && (e.isComposing || e.keyCode===229 || composing===e.target)) {
      e.stopImmediatePropagation();
    }
  }, options);
}
const noteLabel = () => zh() ? 'WorkrPi 选区批注…' : 'WorkrPi review note…';
function matches(a: Selection | null, b: Selection) {
  return a?.doc === b.doc && a.selection === b.selection && a.header === b.header;
}
function annotated(at: Selection, text: string) {
  return text ? `${at.quote}\n\n${zh() ? '批注' : 'Review note'}\n${text}` : at.quote;
}
function reviewItems(view?: EditorView, line?: number) {
  if (!view) return [];
  const at = codeSelection(view);
  if (!at || (line != null && (line < at.first || line > at.last))) return [];
  const scope = notes;
  return [{label:noteLabel(), run: async () => {
    if (editingNote || notes!==scope || !matches(codeSelection(view), at)) return;
    const note = scope.get(at.selection);
    const initial = note?.view === view && matches(at, note.at) ? note.text : '';
    const dialog = new AbortController();
    editingNote = dialog;
    protectComposition(at.header, dialog.signal);
    try {
      const text = await promptInput({
        title: noteLabel(), label: at.header, initial, multiline: true, verbatim: true, signal:dialog.signal,
        hint: zh() ? '保留选区，点击「引用选区」预览。清空可移除批注。' : 'Keep the selection and click Quote selection to preview. Clear to remove.',
        validate: value => safeExcerpt(annotated(at, value.trim())) ? null :
          zh() ? '请移除控制字符，并将引用和批注合计限制在 4096 字节内。' : 'Remove control characters and limit the entire excerpt to 4096 bytes.',
      });
      if (notes!==scope || dialog.signal.aborted || !matches(codeSelection(view), at)) return;
      if (text !== null) {
        if (text.trim()) scope.set(at.selection, {view, at, text: text.trim()});
        else scope.delete(at.selection);
      }
      view.focus();
    } finally {
      dialog.abort();
      if (editingNote===dialog) editingNote=undefined;
    }
  }}];
}
registerLocalizedActions(() => [{
  id:'workrpi.reviewNote', title:noteLabel(), verbatim:true, keywords:['WorkrPi','批注','review note'],
  run: () => {
    const target = document.activeElement;
    if (!target || document.hidden || target.closest('[aria-modal="true"]')) return;
    const view = EditorView.findFromDOM(target as HTMLElement);
    const item = view?.hasFocus ? reviewItems(view)[0] : undefined;
    if (item) return item.run();
    notifications().notify({level:'warning',title:zh() ? '请在源码或差异中选择一段可引用的文字。' : 'Select a quotable passage in source or a diff.'});
  },
}]);
registerMenuGroup({
  id: 'workrpi.review', menus: ['editor'], top: true,
  items: (_, {paths}) => {
    const active = activeEditor();
    return active && paths[0] === active.ctx.path ? reviewItems(active.view) : [];
  },
});
registerDiffViewerProvider({
  id: 'workrpi.review',
  create(data) {
    let host: DiffViewerHost | undefined;
    return {
      attach(viewer) {
        host = viewer;
        const detachReview = attachReview(viewer);
        for (const {view, side} of viewer.panes()) diffPanes.set(view, {path: data.path, side});
        return () => {
          detachReview?.();
          for (const {view} of viewer.panes()) diffPanes.delete(view);
          host = undefined;
        };
      },
      contextMenuItems: ({side, line}) => reviewItems(host?.panes().find(p => p.side === side)?.view, line + 1),
    };
  },
});
function excerpt(kind: string) {
  if (!root()) return null;
  if (kind === 'selection') {
    const draft = preparedSelection();
    if (draft !== undefined) return draft;
    if (!focused?.isConnected || focused.getBoundingClientRect().width <= 0 || getComputedStyle(focused).visibility !== 'visible') return null;
    if (focused.matches('[data-terminal-session]')) return terminalSelection(focused);
    const view = EditorView.findFromDOM(focused as HTMLElement);
    if (!view) return null;
    const at = codeSelection(view);
    if (!at) return null;
    const note = notes.get(at.selection);
    const result = note?.view === view && matches(at, note.at) ? annotated(at, note.text) : at.quote;
    return safeExcerpt(result) ? result : null;
  }
  const input = maybeEditorService()?.activeInput?.();
  const path = relative(input?.path);
  if (kind !== 'diagnostics' || !path || !input?.path || input.kind !== 'file') return null;
  const items = diagnosticsFor(input.path).filter(d => d.severity === 'error' || d.severity === 'warning');
  let result = `${path} · ${zh() ? '诊断' : 'Diagnostics'}`;
  for (const d of items.slice(0, 10)) {
    const row = `\nL${d.range.start.line + 1} ${d.severity}: ${d.message}`;
    if (!safeExcerpt(result + row)) break;
    result += row;
  }
  return result.includes('\n') ? result : null;
}
function releaseIdleEditors() {
  if (!root() || !initialized || restoring) return;
  maybeEditorService()?.releaseCaches?.();
}
installIdleRelease(document,releaseIdleEditors);
registerMenuGroup({
  id:'workrpi.memory',menus:['editor'],
  items:()=>{
    if (!root() || !initialized || restoring || !maybeEditorService()?.releaseCaches) return [];
    const compact=viewBudget()===2;
    const notify=(title:string)=>notifications().notify({level:'info',title,key:'workrpi-memory',system:false});
    return [
      {label:zh()?'释放后台编辑器缓存':'Release inactive editor views',run:()=>{
        releaseIdleEditors();
        notify(zh()?'已释放后台视图，文档仍然打开。':'Inactive views released. Documents remain open.');
      }},
      {label:compact ? (zh()?'恢复默认缓存上限（8 个视图）':'Restore default cache limit (8 views)') :
        (zh()?'限制后台缓存（2 个视图）':'Limit inactive cache (2 views)'),run:()=>{
        if (!root() || restoring) return;
        const next=toggleBudget();
        if (next===2) releaseIdleEditors();
        notify(zh()?`最多缓存 ${next} 个后台视图。`:`Inactive view limit set to ${next}.`);
      }},
    ];
  },
});
// A boolean is the only reply. Never send task, terminal or debugger data
// to the embedding window, and never stop a service to suspend the page.
async function idleReady() {
  const dir=root(), version=navigation;
  const ready=()=>dir && root()===dir && initialized && !restoring && navigation===version && !dirty() &&
    !terminalRuntime()?.useTerminals.getState().tabs.length && !document.querySelector('[aria-modal="true"]');
  if (!ready()) return false;
  try {
    const [term,run,debug]=await Promise.all([commands.termList(),commands.runList(),call(commands.debugSessions())]);
    return !!ready() && Array.isArray(term) && !term.length && Array.isArray(debug) && !debug.length &&
      Array.isArray(run) && run.every(session=>session.running===false);
  } catch {return false;}
}
installDraftPreview();
Object.defineProperties(window,{
  workrpiIdleReady:{value:idleReady},
  workrpiDroppedPaths:{value:takeDroppedPaths},
  workrpiWorkspace:{value:()=>{
    const editor=maybeEditorService();
    if (!editor || !root()) return 'loading';
    return dirty() ? 'dirty' : 'ready';
  }},
  workrpiRecovery:{value:(path:unknown)=>initialized && !restoring ? recoveryBuffer(path) : null},
  workrpiEditorContext:{value:editorContext},
  workrpiReview:{value:()=>dirty() ? null : activeReview()},
  workrpiSnapshot:{value:snapshot},workrpiExcerpt:{value:excerpt},
});
