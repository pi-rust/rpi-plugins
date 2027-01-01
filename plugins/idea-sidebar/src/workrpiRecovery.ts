// An explicit native request names one buffer. No file writes or persistent web storage.
import type { DocModel } from './editor/core/model/document';
import { useI18n } from './platform/i18n';
import { maybeEditorService, notifications } from './workbench/contributions';
import { root, valid, relative } from './workrpiPaths';
import { diskBytes, textOf } from './workrpiSave';
import { mergedText } from './workrpiConflict';

const limit = 12 * 1024;
const size = (s:string)=>new TextEncoder().encode(s).length;
const msg = (zh:string,en:string)=>useI18n.getState().locale==='zh' ? zh : en;
const text = (s:unknown):s is string=>typeof s==='string' && !s.includes('\0') && s.length<=limit;
const ordinary = (path:unknown):path is string=>valid(path) && size(path)<=512 && !path.split('/').some(p=>p.startsWith('.'));
let controller: {get:(path:string)=>DocModel | undefined | null; copy:(s:string)=>Promise<void>} | undefined;
export function installRecovery(get:NonNullable<typeof controller>['get'],copy:NonNullable<typeof controller>['copy']) {
  const owner={get,copy};
  controller=owner;
  return ()=>{ if (controller===owner) controller=undefined; };
}
export async function recoveryBuffer(path:unknown) {
  const dir=root(), owner=controller;
  if (!dir || !owner || document.hidden) return null;
  if (path==='') {
    const input=maybeEditorService()?.activeInput?.();
    const file=relative(input?.path);
    return input?.kind==='file' && ordinary(file) ? file : null;
  }
  if (!ordinary(path)) return null;
  const absolute=dir+'/'+path;
  const model=owner.get(absolute);
  const current=()=>owner===controller && root()===dir && !document.hidden && model && !model.closed &&
    model.path===absolute && owner.get(absolute)===model && !model.virtual && !model.getMeta().readOnly &&
    /^utf-?8$/i.test(model.getMeta().encoding);
  if (!model || !current()) return null;
  if (!model.getMeta().dirty) return JSON.stringify({path,clean:true});
  const at=model.sync.localText;
  if (at.length>limit) return null;
  const base=await model.workrpiBase();
  if (!text(base) || !current() || !model.getMeta().dirty || at!==model.sync.localText) return null;
  const draft=at.toString();
  if (!text(draft)) return null;
  const raw=JSON.stringify({path,base,draft});
  return size(raw)<=limit ? raw : null;
}

let serial=0;
let preview: {key:string;run?:(merge:boolean)=>Promise<void>} | undefined;
export async function closeRecovery() {
  const prior=preview;
  if (!prior) return;
  preview=undefined;
  notifications().expire?.('workrpi-recovery');
  await maybeEditorService()?.closeInput?.(prior.key);
}
// The notification log can outlive a tab. Its actions only hold a key.
function action(key:string,merge:boolean) {
  return ()=>{if (preview?.key===key) void preview.run?.(merge);};
}
export async function recoveryPreview(value:Record<string,unknown>,ready:()=>boolean) {
  const {path,base,draft,missing=false}=value;
  if (typeof missing !== 'boolean') return;
  const owner=controller, dir=root(), editor=maybeEditorService();
  await closeRecovery();
  const key=`workrpi-recovery:${++serial}`;
  const current=()=>ready() && !document.hidden && controller===owner && root()===dir;
  if (!owner || !dir || !editor?.closeInput || !current() || !ordinary(path) || !text(base) || !text(draft) ||
      size(JSON.stringify({path,base,draft}))>limit) return;
  const absolute=dir+'/'+path;
  preview={key};
  const warn=(title:string)=>notifications().notify({level:'warning',title});
  try {
    // A missing original has no current disk version. Never touch that path,
    // even if a replacement appears between preview and recovery.
    const raw=missing ? undefined : await diskBytes(absolute);
    const disk=raw===undefined ? base : textOf(raw);
    const left=missing ? msg('备份时的原文','Original at backup') : msg('当前磁盘','Current disk');
    const {diffInput}=await import('./features/vcs/diffInput');
    if (!current() || preview?.key!==key) return;
    const input=diffInput({path:absolute,left:{type:'text',text:disk,label:left},
      right:{type:'text',text:draft,label:msg('恢复副本','Recovery copy')}});
    await editor.openInput({...input,key,skipReopen:true},{focus:true});
    if (preview?.key!==key || !current()) {await editor.closeInput(key);return;}
    const selected=()=>current() && preview?.key===key && editor.activeInput?.()?.key===key;
    if (!selected()) return;
    preview.run=async (merge:boolean)=>{
      try {
        if (!selected()) return;
        const result=merge ? await mergedText(draft,base,disk) : {result:draft,conflicts:0};
        if (!selected() || (!missing && raw!==await diskBytes(absolute)) || !selected()) {
          warn(msg('文件已变化，请重新预览。','File changed. Preview recovery again.'));
          return;
        }
        await owner.copy(result.result);
        if (preview?.key===key) await closeRecovery();
        if (result.conflicts) warn(msg('请处理合并标记后另存。','Resolve the conflict markers and save separately.'));
      } catch {warn(msg('无法打开副本。','Cannot open recovery copy.'));}
    };
    const actions=[{label:msg('恢复到未命名副本','Recover into copy'),run:action(key,false)}];
    if (!missing && disk!==base && size(disk)<=256*1024 && disk.split('\n',8193).length<=8192)
      actions.push({label:msg('合并到未命名副本','Merge recovery into copy'),run:action(key,true)});
    notifications().notify({level:'info',sticky:true,system:false,userInitiated:true,key:'workrpi-recovery',actions,
      title:missing ? msg('原文件已不在原路径。请核对备份时的原文和编辑，恢复到未命名副本。','Original file missing. Compare the saved original and edits, then recover into an untitled copy.') : msg('请核对恢复副本，原文件保持不变。','Review the recovery copy. The original file stays unchanged.')});
  } catch {if(current()) warn(msg('无法预览，已保留加密副本。','Preview unavailable. The encrypted copy is retained.'));}
}
