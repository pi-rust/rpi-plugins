// Persist only file indexes. Pane IDs and input payloads are instance-local.
import type { TabsState, LayoutNode } from './editor/core/model/tabs';
import { nodeId } from './editor/core/model/tabs';
import { maybeEditorService } from './workbench/contributions';
import { relative, valid, root } from './workrpiPaths';

type Edge='right'|'bottom';
type Group={tabs:number[];selected:number;anchor?:number;edge?:Edge;percent?:number};
type Split={groups:Group[];current:number};
const maxGroups=4, maxTabs=32;
let tabs:(()=>TabsState)|undefined;
export function bindGroups(get:()=>TabsState) {
  tabs=get;
  return ()=>{if(tabs===get) tabs=undefined;};
}
export function captureGroups(files:string[],active:string|null):Split | undefined {
  const state=tabs?.();
  if (!state || !active || state.layout.kind!=='split') return;
  const sizes=maybeEditorService()?.snapshotSplitLayouts?.();
  const groups:Group[]=[];
  let current=-1;
  function visit(node:LayoutNode,index:number):boolean {
    if (!state || index>=maxGroups) return false;
    if (node.kind==='pane') {
      const pane=state.panes[node.paneId];
      if (!pane) return false;
      const group=groups[index]!;
      for (const tab of pane.tabs) {
        const path=tab.input.kind==='file' && relative(tab.input.path);
        if (!path) continue;
        const file=files.indexOf(path);
        if (file<0) continue;
        if (!group.tabs.includes(file)) group.tabs.push(file);
        if (tab.id===pane.active) group.selected=file;
      }
      if (state.activePane===pane.id) current=index;
      return group.selected>=0;
    }
    const [a,b]=node.children;
    if (!a || !b || node.children.length!==2 || groups.length>=maxGroups) return false;
    const percent=Math.round(sizes?.[node.id]?.[nodeId(a)]??50);
    const next=groups.length;
    groups.push({tabs:[],selected:-1,anchor:index,edge:node.dir==='row'?'right':'bottom',percent:Math.max(1,Math.min(99,percent))});
    return visit(a,index) && visit(b,next);
  }
  groups.push({tabs:[],selected:-1});
  if (!visit(state.layout,0)) return;
  const split={groups,current};
  return validGroups(split,files,active) ? split : undefined;
}
function validGroups(value:unknown,files:string[],active:string|null):value is Split {
  if (!value || typeof value!=='object' || !active || !files.every(valid) || new Set(files).size!==files.length) return false;
  const {groups,current}=value as Split;
  if (!Array.isArray(groups) || groups.length<2 || groups.length>maxGroups || !Number.isInteger(current)) return false;
  const seen=new Set<number>();
  let count=0;
  for (const [i,g] of groups.entries()) {
    if (!g || !Array.isArray(g.tabs) || !g.tabs.length || g.tabs.length>files.length || !g.tabs.includes(g.selected) ||
        new Set(g.tabs).size!==g.tabs.length) return false;
    for (const n of g.tabs) {
      if (!Number.isInteger(n) || n<0 || n>=files.length || ++count>maxTabs) return false;
      seen.add(n);
    }
    if (i===0) {
      if (g.anchor!==undefined || g.edge!==undefined || g.percent!==undefined) return false;
    } else if (g.anchor==null || !Number.isInteger(g.anchor) || g.anchor<0 || g.anchor>=i ||
      (g.edge!=='right' && g.edge!=='bottom') || g.percent==null || !Number.isInteger(g.percent) ||
      g.percent<1 || g.percent>99) return false;
  }
  return seen.size===files.length && groups[current]?.selected===files.indexOf(active);
}

export async function restoreGroups(value:unknown,files:string[],active:string|null,line:number|null,ready:()=>boolean) {
  const editor=maybeEditorService(),get=tabs,dir=root();
  if (!dir || !get || !editor || !validGroups(value,files,active) || get().layout.kind!=='pane') return false;
  const current=()=>get===tabs && dir===root() && ready();
  const ids:string[]=[];
  const ratios=new Map<string,number>();
  for (const [i,group] of value.groups.entries()) {
    let pane=i===0 ? get().activePane : undefined;
    const anchor=ids[group.anchor??0];
    if (i && !anchor) return false;
    for (const file of group.tabs) {
      if (!current()) return true;
      const before=get();
      if (pane && !before.panes[pane]) return true;
      try {
        await editor.openFile(dir+'/'+files[file],{focus:false,pane:pane??anchor,edge:pane?undefined:group.edge});
      } catch {continue;}
      if (!current()) return true;
      if (!pane) {
        const after=get();
        pane=Object.keys(after.panes).find(id=>!before.panes[id]);
        if (!pane) return false;
        const added=pane;
        const remember=(node:LayoutNode)=>{
          if (node.kind!=='split') return;
          if (node.children.some(child=>child.kind==='pane' && child.paneId===added)) ratios.set(node.id,group.percent!);
          else node.children.forEach(remember);
        };
        remember(after.layout);
      }
    }
    if (!pane) return false;
    ids.push(pane);
  }
  const order=ids.map((_,i)=>i).sort((a,b)=>Number(a===value.current)-Number(b===value.current));
  for (const i of order) {
    if (!current()) return true;
    const file=files[value.groups[i]!.selected]!;
    try {await editor.openFile(dir+'/'+file,{focus:false,pane:ids[i],
      selection:i===value.current && line ? {line:line-1,col:0} : undefined});} catch { /* removed file */ }
  }
  if (!current()) return true;
  const sizes:Record<string,Record<string,number>>={};
  function size(node:LayoutNode) {
    if (node.kind!=='split') return;
    const n=ratios.get(node.id),[a,b]=node.children;
    if (n && a && b) sizes[node.id]={[nodeId(a)]:n,[nodeId(b)]:100-n};
    node.children.forEach(size);
  }
  size(get().layout);
  for (let i=0;i<10 && current();i++) {
    if (Object.keys(editor.snapshotSplitLayouts?.()??{}).length===ratios.size) {
      editor.restoreSplitLayouts?.(sizes);
      break;
    }
    await new Promise(resolve=>setTimeout(resolve,25));
  }
  return true;
}
