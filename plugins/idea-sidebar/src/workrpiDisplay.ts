// Only known UI presets cross the layout boundary. Never serialize a settings
// object, user-defined key bindings, installed font lists or paths.
import { useProject } from './platform/project';
import { PRESETS } from './platform/keymap';
import { call, commands } from './platform/ipc';
import { root } from './workrpiPaths';

const faces = new Map([['jetbrains-mono','JetBrains Mono'],['menlo','Menlo'],['monaco','Monaco'],
  ['sf-mono','SF Mono'],['courier-new','Courier New'],['consolas','Consolas'],['monospace','monospace']]);
type Display = {font?:string; size?:number; zoom?:number; keymap?:string};
function numberIn(value:unknown,min:number,max:number):value is number {
  return typeof value==='number' && Number.isSafeInteger(value) && value>=min && value<=max;
}
function preset(key:unknown):key is string {
  return typeof key==='string' && Object.prototype.hasOwnProperty.call(PRESETS,key);
}
export function displaySnapshot():Display | undefined {
  const s=useProject.getState().settings;
  if (!s) return;
  const display:Display={};
  const font=typeof s.editor?.fontFamily==='string' ? s.editor.fontFamily.toLowerCase() : undefined;
  for (const [id,name] of faces) if (name.toLowerCase()===font) display.font=id;
  if (numberIn(s.editor?.fontSize,6,72)) display.size=s.editor.fontSize;
  if (numberIn(s.appearance?.zoom,50,300)) display.zoom=s.appearance.zoom;
  if (preset(s.keymap)) display.keymap=s.keymap;
  return Object.keys(display).length ? display : undefined;
}
// The service gets a private, ephemeral HOME for this one workspace. Write only
// the four named presentation preferences through the same API as Settings.
// Otherwise the next settingsChanged event resets all restored preferences.
export async function restoreDisplay(value:unknown, current:()=>boolean) {
  if (!value || typeof value!=='object' || Array.isArray(value)) return;
  const dir=root();
  const initial=useProject.getState().settings;
  if (!dir || !initial) return;
  const {font,size,zoom,keymap}=value as Display;
  const entries:[string,unknown][]=[];
  const family=typeof font==='string' ? faces.get(font) : undefined;
  if (family && family!==initial.editor?.fontFamily) entries.push(['editor.fontFamily',family]);
  if (numberIn(size,6,72) && size!==initial.editor?.fontSize) entries.push(['editor.fontSize',size]);
  if (numberIn(zoom,50,300) && zoom!==initial.appearance?.zoom) entries.push(['appearance.zoom',zoom]);
  if (preset(keymap) && keymap!==initial.keymap) entries.push(['keymap',keymap]);
  for (const [key,setting] of entries) {
    if (!current() || dir!==root()) return;
    const settings=await call(commands.settingsSet('global',key,JSON.stringify(setting)));
    if (!current() || dir!==root()) return;
    useProject.setState({settings});
  }
}
