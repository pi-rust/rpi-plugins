// Local preview only. The native host reads a selection on click and confirms
// the destination independently. No user document or conversation is stored.
import { activeEditor } from './editor/api';
import { useI18n } from './platform/i18n';
import { registerMenuGroup, maybeEditorService, notifications } from './workbench/contributions';
import { FILES_DRAG, registerDropTarget } from './ui/pointerDrag';
import type { TestNode } from './features/run/testing/results';
import { relative, root, valid } from './workrpiPaths';

const MAX = 4096;
const encoder = new TextEncoder();
const msg = (zh:string, en:string) => useI18n.getState().locale === 'zh' ? zh : en;
const safe = (s:string) => s.length <= MAX && encoder.encode(s).length <= MAX &&
  !/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(s);
let pending: {panel: HTMLElement; body: HTMLTextAreaElement; value: string; project: string; restore?: () => void} | undefined;
let generation=0;
// A native hit test and a fresh host grant are required to request these paths.
// Never put a project path in a system drag or clipboard payload.
let released: {project: string; paths: string; at: number} | undefined;
export function takeDroppedPaths() {
  const item = released;
  released = undefined;
  if (!item || item.project !== root() || performance.now() - item.at > 2500) return null;
  return item.paths;
}
let cancelDrop: (()=>void) | undefined;

export function clearDraftPreview() {
  generation++;
  released=undefined;
  cancelDrop?.();
  pending?.panel.remove();
  pending=undefined;
}
export function preparedSelection(): string | null | undefined {
  if (!pending) return undefined;
  const {panel,body,value,project}=pending;
  if (!panel.isConnected || !panel.offsetWidth || project!==root() || value!==body.value || getComputedStyle(panel).visibility!=='visible') return null;
  return value;
}
function panel() {
  const el=document.createElement('section');
  el.style.cssText='position:fixed;bottom:32px;left:50%;transform:translateX(-50%);z-index:1100;width:min(480px,calc(100% - 24px));box-sizing:border-box;border:1px solid var(--border);border-radius:8px;background:var(--bg-elev);color:var(--fg);box-shadow:0 5px 24px #0003;padding:12px;display:grid;gap:8px;font-size:13px;';
  document.body.append(el);
  return el;
}
function dismissPreview() {
  const restore = pending?.project===root() && pending?.panel.contains(document.activeElement) ? pending.restore : undefined;
  clearDraftPreview();
  restore?.();
}
function prepare(text:string, restore?:()=>void) {
  clearDraftPreview();
  const project=root();
  if(!project || !text.trim() || !safe(text)) {
    notifications().notify({level:'warning',title:msg('无法引用。请检查路径、控制字符和 4096 字节上限。','Cannot quote. Check paths, control characters and the 4,096-byte limit.')});
    return;
  }
  const box=panel();
  box.dataset.workrpiDraft='';
  box.setAttribute('role','dialog');
  box.setAttribute('aria-label',msg('WorkrPi 草稿预览','WorkrPi draft preview'));
  const title=document.createElement('strong');
  title.textContent=msg('检查内容后，点击工作区上方的「引用选区」','Review, then click Quote selection above the workspace');
  const body=document.createElement('textarea');
  body.readOnly=true;
  body.spellcheck=false;
  body.setAttribute('aria-label',msg('将要引用的文字','Proposed excerpt'));
  body.style.cssText='font:12px/1.5 ui-monospace,monospace;white-space:pre-wrap;resize:vertical;max-height:40vh;background:var(--bg);color:inherit;padding:6px;border:1px solid var(--border);';
  body.rows=Math.max(2,Math.min(9,text.split('\n').length+1));
  body.value=text;
  const close=document.createElement('button');
  close.type='button';
  close.textContent=msg('关闭预览','Close preview');
  close.style.cssText='justify-self:end;cursor:pointer;background:transparent;color:inherit;border:1px solid var(--border);padding:4px 8px;border-radius:4px;';
  close.onclick=dismissPreview;
  box.addEventListener('keydown', e=>{
    if (e.key!=='Tab' || e.isComposing || e.altKey || e.ctrlKey || e.metaKey) return;
    // WebKit may skip buttons when full keyboard access is off. Keep both ends open.
    if ((e.target===body && !e.shiftKey) || (e.target===close && e.shiftKey)) {
      e.preventDefault();
      (e.shiftKey ? body : close).focus({preventScroll:true});
    }
  });
  box.append(title,body,close);
  pending={panel:box,body,value:text,project,restore};
  close.focus({preventScroll:true});
}
export function showDraftDrop(paths: string[]) {
  clearDraftPreview();
  const project=root();
  if (!project) return ()=>{};
  const onRelease = (event: PointerEvent) => {
    if (!event.isTrusted || event.button !== 0 || !event.isPrimary || root() !== project ||
        (event.clientX >= 0 && event.clientX < innerWidth && event.clientY >= 0 && event.clientY < innerHeight) ||
        !paths.length || paths.length > 16) return;
    const names=paths.map(relative);
    if (!names.every(valid) || names.some(p=>p.split('/').some(part=>part.startsWith('.')))) return;
    const value=JSON.stringify([...new Set(names)]);
    if (!safe(value)) return;
    const item = {project, paths:value, at:performance.now()};
    released=item;
    setTimeout(()=>{if (released===item) released=undefined;},2500);
  };
  window.addEventListener('pointerup', onRelease, true);
  const drop=panel();
  drop.dataset.workrpiDrop='';
  drop.textContent=msg('拖到这里预览路径，或拖到 WorkrPi 会话输入框后确认','Drop here to preview paths or onto the WorkrPi message field to confirm');
  drop.style.border='2px dashed var(--accent)';
  drop.style.textAlign='center';
  drop.style.padding='18px 12px';
  const unregister=registerDropTarget(drop,{
    accepts: kind=>kind===FILES_DRAG,
    over: ()=>{drop.style.outline='3px solid var(--accent)';},
    leave: ()=>{drop.style.outline='';},
    drop: data=>{
      if(root()!==project || !data.paths || !data.paths.length || data.paths.length>16) return prepare('');
      const names=data.paths.map(relative);
      if(!names.every(valid))return prepare('');
      prepare([...new Set(names)].map(name=>'@'+name).join('\n'));
    },
  });
  const end=()=>{window.removeEventListener('pointerup',onRelease,true);unregister();drop.remove();if(cancelDrop===end)cancelDrop=undefined;};
  cancelDrop=end;
  // ProjectView releases its drag before it delivers the drop callback.
  return ()=>{window.removeEventListener('pointerup',onRelease,true);setTimeout(end,0);};
}
export function failureItem(node:TestNode, cwd:string) {
  const epoch=generation;
  return {label:msg('WorkrPi 引用测试失败…','Quote failure in WorkrPi…'),run:()=>{
    const project=root();
    if (epoch!==generation || node.children.length || node.own!=='failed' || !project) return;
    const where=node.location;
    const path=where?.resolve==='path' ? relative(where.path.startsWith('/') ? where.path : `${cwd}/${where.path.replace(/^\.\//,'')}`) : undefined;
    const line=where?.line;
    let text=`${msg('测试失败','Failed test')} · ${node.name}`;
    if(path)text+='\n'+path+(line && Number.isSafeInteger(line) && line>0 ? ` · L${line}`:'');
    // Do not pull normal test output or a sibling failure into the draft.
    const count=node.failureLines ?? 0;
    const details=count>0 ? node.output.slice(-count, node.output.length-count+80) : [];
    let omitted=count>details.length;
    for (const raw of details) {
      const row=raw.replaceAll(project+'/', '').replace(/\r$/,'');
      if (!safe(text+'\n'+row)) {omitted=true;break;}
      text+='\n'+row;
    }
    if(omitted && safe(text+'\n…')) text+='\n…';
    prepare(text);
  }};
}
export function installDraftPreview() {
  window.addEventListener('pointerdown',event=>{
    released=undefined;
    if(pending && !pending.panel.contains(event.target as Node)) clearDraftPreview();
  },true);
  window.addEventListener('keydown',event=>{
    if (event.key!=='Escape' || event.isComposing || event.keyCode===229) return;
    released=undefined;
    if (pending && pending.panel.contains(event.target as Node)) {
      event.preventDefault();event.stopPropagation();dismissPreview();
    }
  },true);
  window.addEventListener('workrpi-context',event=>{
    if ((event as CustomEvent).detail?.resetDraft===true) clearDraftPreview();
  });
  window.addEventListener('workrpi-open',clearDraftPreview);
  registerMenuGroup({id:'workrpi.position',menus:['editor','projectView'],top:true,
    items:(menu,{paths,dirs})=>{
      const epoch=generation;
      if(!paths.length || paths.length>16 || dirs?.some(Boolean)) return [];
      const names=paths.map(relative);
      if (!names.every(valid)) return [];
      if (menu==='editor') {
        const cursor=maybeEditorService()?.activeCursor();
        if(!cursor || cursor.path!==paths[0])return [];
        return [{label:msg('WorkrPi 引用光标位置…','Quote location in WorkrPi…'),run:()=>{
          const now=maybeEditorService()?.activeCursor();
          if(epoch===generation && now?.doc===cursor.doc && now.path===cursor.path && now.offset===cursor.offset && relative(cursor.path)===names[0]) {
            const view=activeEditor()?.view;
            prepare(`${names[0]} · L${cursor.line+1} · C${cursor.col+1}`, ()=>{
              const current=activeEditor();
              if(view && current?.view===view && current.ctx.path===cursor.path && view.dom.isConnected && view.dom.offsetWidth) view.focus();
            });
          }
        }}];
      }
      const items=[{label:msg('WorkrPi 引用文件路径…','Quote paths in WorkrPi…'),run:()=>{if(epoch===generation)prepare(names.map(n=>'@'+n).join('\n'));}}];
      if(names.length===1 && names[0]?.toLowerCase().endsWith('.xml')) {
        const path=paths[0]!;
        items.push({label:msg('作为测试报告打开','Open as test report'),run:()=>{
          const version=epoch;
          void import('./features/run/importedTests').then(({importTests})=>{
            if(version===generation && relative(path)===names[0]) void importTests(path);
          });
        }});
      }
      return items;
    },
  });
}
