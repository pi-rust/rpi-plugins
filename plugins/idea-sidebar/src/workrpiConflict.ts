// Both the Rust service and the editor can report disk conflicts. Do not offer
// the upstream force-write action in a checkout shared with an external editor.
import type { Text } from '@codemirror/state';
import { call, commands, type DocId } from './platform/ipc';
import { useI18n } from './platform/i18n';
import { maybeEditorService, notifications, registerMenuGroup } from './workbench/contributions';
import { confirm } from './workbench/messages';
import { activeEditor } from './editor/api';
import { toBase64 } from './platform/base64';
import { relative, root } from './workrpiPaths';
import { diskBytes, textOf } from './workrpiSave';

const LIMIT = 1024 * 1024;
const msg = (zh: string, en: string) => useI18n.getState().locale === 'zh' ? zh : en;

export function conflictMenu(lookup: (path: string) => ReturnType<typeof diskConflict> | undefined) {
  return registerMenuGroup({id:'workrpi.conflict', menus:['editor'], top:true,
    items: (_menu, {paths}) => {
      const editor = activeEditor();
      if (!editor || editor.ctx.path !== paths[0]) return [];
      const item = lookup(editor.ctx.path);
      return item?.doc === editor.ctx.doc ? [...item.actions, item.saveCopy] : [];
    },
  });
}

export function diskConflict(doc: DocId, path: string, deleted: boolean, current: () => Text | null,
    base: () => Promise<string | null> | undefined, openCopy: (text:string) => Promise<void>) {
  const name = path.split('/').pop();
  const key = `disk-conflict:${path}`;
  const notify = (title: string) => notifications().notify({level: 'warning', title});
  // Missing paths have no current disk side. Never re-open or create that path here.
  async function preserve(action: 'original' | 'copy') {
    const at = current();
    if (!at || !relative(path)) return;
    if (at.length > LIMIT || new TextEncoder().encode(at.toString()).length > LIMIT) {
      notify(msg('编辑器文字超过 1 MiB，请手动另存。', 'Editor text exceeds 1 MiB. Save it separately.'));
      return;
    }
    try {
      if (action==='copy') {
        await openCopy(at.toString());
        return;
      }
      const original = await base();
      if (at!==current() || !relative(path)) return;
      if (original == null || new TextEncoder().encode(original).length > LIMIT) {
        notify(msg('没有可核对的 1 MiB 以内原文。请保留编辑器副本。',
                   'No verified original up to 1 MiB. Keep a copy of the editor text.'));
        return;
      }
      await compare(at, original, msg('上次核对的原文', 'Last verified original'));
    } catch {
      notify(msg('无法打开原文对比或副本。请手动另存。', 'Could not open the comparison or copy. Save separately.'));
    }
  }
  async function compare(at: Text, text: string, label: string) {
    const {diffInput} = await import('./features/vcs/diffInput');
    if (at !== current() || !relative(path)) return;
    const input = diffInput({path,
      left: {type:'text', text, label},
      right: {type:'text', text:at.toString(), label:msg('编辑器快照', 'Editor snapshot')},
    });
    await maybeEditorService()?.openInput({...input, skipReopen:true}, {focus:true});
  }
  async function review(action: 'compare' | 'merge' | 'reload') {
    const at = current();
    if (!at) return;
    try {
      if (at.length > LIMIT || new TextEncoder().encode(at.toString()).length > LIMIT) throw new Error('Large buffer');
      const disk = await diskBytes(path);
      const text = textOf(disk);
      if (at !== current()) return;
      if (action === 'merge') {
        const original = await base();
        const local = at.toString();
        if (original == null || [local, original, text].some(t=>new TextEncoder().encode(t).length>256*1024 ||
            t.split('\n',8193).length>8192)) {
          notify(msg('缺少可核对的原文，或文件超过合并上限。请使用对比。',
                     'No verified base or merge limit exceeded. Compare versions instead.'));
          return;
        }
        const {result,conflicts}=await mergedText(local,original,text);
        if (at !== current() || await diskBytes(path) !== disk || at !== current()) {
          notify(msg('内容已变化，请重新合并。', 'Contents changed. Start the merge again.'));
          return;
        }
        await openCopy(result);
        notify(conflicts ? msg(`合并副本中有 ${conflicts} 处冲突。请处理标记并另存。`,
                               `Resolve ${conflicts} marked conflicts in the copy before saving it separately.`) :
          msg('已合并到未命名副本。请核对并另存。', 'Merged into an untitled copy. Review it and save separately.'));
        return;
      }
      if (action === 'compare') {
        await compare(at, text, msg('磁盘快照', 'Disk snapshot'));
        return;
      }
      const ok = await confirm({
        title:msg('丢弃未保存的编辑？', 'Discard unsaved edits?'),
        message:msg(`使用磁盘中的 ${name} 替换编辑器内容。需要保留的改动请先另存。`,
                    `Replace the editor buffer with ${name} from disk. Save a copy of any edits you want to keep first.`),
        ok:msg('丢弃并重新加载', 'Discard and reload'), focusCancel:true, verbatim:true,
      });
      if (!ok || !relative(path)) return;
      if (at !== current() || await diskBytes(path) !== disk || at !== current()) {
        notify(msg('内容已变化，已取消重新加载。', 'Contents changed. Reload cancelled.'));
        return;
      }
      await call(commands.docReloadFromDisk(doc));
      const loaded = await call(commands.docSnapshot(doc));
      if (loaded.id !== doc || loaded.path !== path || loaded.dirty || loaded.text !== text.replace(/\r\n?/g, '\n')) {
        notify(msg('重新加载后内容已变化，请重新检查文件。', 'Contents changed during reload. Review the file again.'));
      }
    } catch {
      notify(msg('无法读取或对比文件。请检查文件是否存在，以及是否为 1 MiB 以内的 UTF-8 文本。',
                 'Cannot read or compare the file. Check that it exists and is UTF-8 text up to 1 MiB.'));
    }
  }
  const actions = deleted ? [
    {label:msg('对照上次核对的原文', 'Compare with last verified original'), run:()=>void preserve('original')},
    {label:msg('保留编辑器副本', 'Keep an editor copy'), run:()=>void preserve('copy')},
  ] : [
    {label:msg('对比两个版本', 'Compare versions'), run:()=>void review('compare')},
    {label:msg('合并到副本', 'Merge into copy'), run:()=>void review('merge')},
    {label:msg('从磁盘重新加载…', 'Reload from disk…'), run:()=>void review('reload')},
  ];
  notifications().notify({level:'warning', key, sticky:true, actions,
    title:deleted ? msg(`${name} 已被外部删除`, `${name} was deleted on disk`) :
                    msg(`${name} 已被外部修改`, `${name} changed on disk`),
    body:deleted ? msg('未重新创建文件。请另存编辑器中的修改。', 'The file was not recreated. Save your edits as a copy.') :
                   msg('已保留磁盘内容和未保存的编辑。请先对比两个版本。', 'Both versions are preserved. Compare them before reloading.'),
  });
  const saveCopy = {label:msg('另存编辑器副本…', 'Save editor copy…'), run:()=>saveEditorCopy(path, current)};
  return {doc, actions, saveCopy};
}

// A conflict may refer to a deleted file. Only create a new plain-text file
// directly under the original project root, never write through its old path.
let savingCopy = false;
async function saveEditorCopy(path:string, current:()=>Text | null) {
  const dir=root(), editor=maybeEditorService(), at=current();
  const selected=()=>editor?.activeInput?.();
  const input=selected();
  if (savingCopy || !dir || !relative(path) || document.hidden || !at || !editor?.onActiveInputChange ||
      input?.kind!=='file' || input.path!==path) return;
  const warn=(title:string)=>notifications().notify({level:'warning',title,system:false});
  const text=at.length<=LIMIT ? at.toString() : null;
  const bytes=text===null ? null : new TextEncoder().encode(text);
  if (!bytes || bytes.length>LIMIT || text?.includes('\0') || new TextDecoder('utf-8',{ignoreBOM:true}).decode(bytes)!==text) {
    warn(msg('只能另存 1 MiB 以内的 UTF-8 文本。','Only UTF-8 text up to 1 MiB can be copied.'));
    return;
  }
  const suffix=Array.from(crypto.getRandomValues(new Uint8Array(8)),n=>n.toString(16).padStart(2,'0')).join('');
  const name=`Editor-copy-${suffix}.txt`, target=`${dir}/${name}`;
  if (target.toLowerCase()===path.toLowerCase() || relative(target)!==name) return;
  const dialog=new AbortController(), {signal}=dialog;
  const cancel=()=>dialog.abort();
  const live=()=>!signal.aborted && !document.hidden && root()===dir && relative(target)===name &&
    !!relative(path) && editor===maybeEditorService() && selected()?.key===input.key && current()===at;
  const off=editor.onActiveInputChange(cancel);
  savingCopy=true;
  try {
    document.addEventListener('visibilitychange',cancel,{signal});
    window.addEventListener('workrpi-open',cancel,{signal});
    window.addEventListener('workrpi-context',e=>{if ((e as CustomEvent).detail?.resetDraft===true) cancel();},{signal});
    const ok=await confirm({title:msg('另存编辑器副本？','Save an editor copy?'),
      message:msg(`将 ${relative(path)} 的编辑器文字保存到项目根目录的 ${name}。使用 UTF-8 和 LF 换行，不覆盖已有文件。`,
        `Save the editor text of ${relative(path)} as ${name} in the project root using UTF-8 and LF. Existing files will be left untouched.`),
      ok:msg('创建副本','Create copy'),focusCancel:true,verbatim:true,signal});
    if (!ok || !live()) return;
    const data=toBase64(bytes);
    await call(commands.fsCreateFileBytes(target,data));
    if (!live()) return;
    const actual=await diskBytes(target);
    if (!live()) return;
    if (actual!==atob(data)) throw new Error('Copy changed');
    notifications().notify({level:'info',title:msg(`已核对副本 ${name}`,`Verified copy ${name}`),system:false});
  } catch {
    if (live()) warn(msg(`无法确认副本 ${name}，请检查目标文件。`,`Could not verify ${name}. Check the destination.`));
  } finally {
    cancel(); off(); savingCopy=false;
  }
}

export async function mergedText(local:string,original:string,text:string) {
  const {mergeChanges} = await import('./features/vcs/mergeDiff3');
  const changes = mergeChanges(local, original, text);
  if (!changes) throw new Error('Merge unavailable');
  const parts: string[] = [];
  let pos = 0, conflicts = 0;
  const lines = (s:string) => s && !s.endsWith('\n') ? s+'\n' : s;
  for (const c of changes) {
    parts.push(original.slice(pos,c.baseFrom));
    if (c.kind === 'conflict') {
      conflicts++;
      parts.push('<<<<<<< Editor\n', lines(c.left), '||||||| Base\n', lines(c.base),
                 '=======\n', lines(c.right), '>>>>>>> Disk\n');
    } else parts.push(c.kind === 'right' ? c.right : c.left);
    pos = c.baseTo;
  }
  parts.push(original.slice(pos));
  return {result:parts.join(''),conflicts};
}
