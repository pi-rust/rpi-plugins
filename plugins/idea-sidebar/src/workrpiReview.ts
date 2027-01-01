// A read-only, disposable diff. Decisions and disk writes stay in native UI.
import { maybeEditorService, notifications } from './workbench/contributions';
import { useI18n } from './platform/i18n';
import { root, valid } from './workrpiPaths';
import type { DiffViewerHost } from './features/vcs/diffViewerProviders';

const limit = 256 * 1024;
type Review = {ticket:string; key:string; path:string; viewer?: DiffViewerHost};
let current: Review | undefined;
function bounded(text:unknown): text is string {
  return typeof text === 'string' && !text.includes('\0') && text.length <= limit && new TextEncoder().encode(text).length <= limit;
}
export function attachReview(viewer: DiffViewerHost) {
  const review = current;
  if (!review || viewer.data.path !== review.path || maybeEditorService()?.activeInput?.()?.key !== review.key) return;
  review.viewer = viewer;
  return () => { if (review.viewer === viewer) review.viewer = undefined; };
}
export function activeReview() {
  const review = current;
  const input = maybeEditorService()?.activeInput?.();
  if (!root() || !review || input?.key !== review.key || input.path !== review.path || document.hidden) return null;
  const panes = review.viewer?.panes();
  return panes?.length && panes.every(({view}) => view.dom.isConnected && view.dom.offsetWidth > 0 && view.state.readOnly)
    ? review.ticket : null;
}
export async function reviewEvent(value: Record<string,unknown>, ready:()=>boolean) {
  const {ticket,path,line,before,after,absentBefore} = value;
  const editor = maybeEditorService();
  if (!editor?.closeInput || typeof ticket !== 'string' || !/^[a-f0-9]{8}-(?:[a-f0-9]{4}-){3}[a-f0-9]{12}$/.test(ticket)) return;
  const previous = current;
  if (value.kind === 'reviewClose') {
    if (previous?.ticket !== ticket) return;
    current = undefined;
    const dir = root();
    await editor.closeInput(previous.key);
    if (value.stale === true && dir && root() === dir && !current && !document.hidden) {
      notifications().notify({level:'warning',title:useI18n.getState().locale === 'zh'
        ? '文件版本需要重新核对。审核已关闭，请检查磁盘内容。'
        : 'Review closed. Check the file on disk before continuing.'});
    }
    return;
  }
  const dir = root();
  if (value.verifiedSnapshots !== true || !dir || !ready() || !valid(path) || path.split('/').some(part=>part.startsWith('.')) ||
      !bounded(before) || !bounded(after) || typeof line !== 'number' || !Number.isSafeInteger(line) || line<1 || line>32769) return;
  if (absentBefore!==undefined && typeof absentBefore!=='boolean') return;
  if (absentBefore && (before!=='' || after==='' || line!==1)) return;
  const review: Review = {ticket, key:`workrpi-review:${ticket}`, path:`${dir}/${path}`};
  current = review;
  if (previous) await editor.closeInput(previous.key);
  const {diffInput} = await import('./features/vcs/diffInput');
  if (current !== review || root() !== dir || !ready()) return;
  const zh = useI18n.getState().locale === 'zh';
  const original = absentBefore ? (zh?'登记时路径不存在':'Path absent at registration') :
    before==='' ? (zh?'空白对照':'Empty comparison') : (zh?'撤销待审改动后':'Without pending edits');
  const input = diffInput({path:review.path, line:line-1,
    left:{type:'text', text:before, label:original},
    right:{type:'text', text:after, label:zh?'已核对的磁盘版本':'Verified disk version'},
  });
  await editor.openInput({...input,key:review.key,skipReopen:true},{focus:true});
  if (current !== review || root() !== dir) await editor.closeInput(review.key);
}
