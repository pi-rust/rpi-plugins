// Extra comparison for ordinary UTF-8 buffers. The unmodified Rust backend
// still performs its own save-time check and owns the actual file write.
import type { Text } from '@codemirror/state';
import type { DocMeta } from './editor/core/model/docMeta';
import { call, commands } from './platform/ipc';
import { relative } from './workrpiPaths';

const PAGE = 1024 * 1024;
const MAX = 8 * PAGE;
const utf8 = new TextDecoder('utf-8', {fatal:true});
function bytesOf(raw:string) {
  const bytes = new Uint8Array(raw.length);
  for (let i=0; i<raw.length; i++) bytes[i]=raw.charCodeAt(i);
  return bytes;
}
export function textOf(raw:string) {
  return utf8.decode(bytesOf(raw)).replace(/\r\n?/g, '\n');
}
// Keep comparison previews at 1 MiB. Only the save guard may request more.
export function diskBytes(path:string) {return readTextBytes(path, PAGE);}
async function readTextBytes(path:string, limit:number, current:()=>boolean=()=>true) {
  const parts:string[]=[];
  let size:number|undefined, at=0;
  do {
    if (!relative(path) || !current()) throw new Error('Unavailable path');
    const {offset, total, data} = await call(commands.fsReadRange(path, at, PAGE));
    if (!relative(path) || !current() || offset!==at || !Number.isSafeInteger(total) || total<at ||
        total>limit || (size!==undefined && size!==total) || typeof data!=='string' ||
        data.length>4*Math.ceil(PAGE/3)) throw new Error('Invalid size');
    const raw=atob(data);
    if (raw.length!==Math.min(total-at,PAGE) || raw.includes('\0')) throw new Error('Invalid text');
    parts.push(raw);
    size=total;
    at+=raw.length;
  } while (at<size);
  return parts.join('');
}

// A baseline lives only as long as its model. The captured bytes preserve BOM
// and mixed line endings. Never baseline a subsequently edited disk version.
export class DiskBaseline {
  private snapshot?: {path:string; value:Promise<string | null>};
  private warned = false;

  capture(path:string, encoding:string, clean:Text, origin: 'clean' | 'remote' | 'dirty' = 'clean') {
    if (!relative(path) || !/^utf-?8$/i.test(encoding) || clean.length>MAX ||
        new TextEncoder().encode(clean.toString()).length>MAX) {
      this.snapshot=undefined;
      return;
    }
    // A remote patch can also be an IDE refactoring not yet saved. In that
    // case retain the previous clean baseline until a save has succeeded.
    const prior=origin==='remote' && this.snapshot?.path===path ? this.snapshot.value : null;
    const snapshot={path,value:Promise.resolve<string|null>(null)};
    this.snapshot=snapshot;
    if (origin!=='dirty') {
      snapshot.value=readTextBytes(path,MAX,()=>snapshot===this.snapshot)
        .then(raw=>textOf(raw)===clean.toString() ? raw : prior).catch(()=>null);
    }
    this.warned=false;
  }

  async base(path:string) {
    const snapshot = this.snapshot;
    if (!snapshot || snapshot.path !== path) return null;
    const raw = await snapshot.value;
    return snapshot === this.snapshot && raw !== null ? textOf(raw) : null;
  }

  async permits(path:string, conflict:()=>void) {
    const baseline=this.snapshot;
    if (!baseline) return true;
    const expected=await baseline.value;
    const disk=expected!==null && baseline.path===path ? await readTextBytes(path,MAX,()=>baseline===this.snapshot).catch(()=>null) : null;
    if (baseline !== this.snapshot) return false;
    if (disk!==null && disk===expected && relative(path)) return true;
    if (!this.warned) {this.warned=true;conflict();}
    return false;
  }

  async verify(path:string, saved:Text, meta:DocMeta) {
    const baseline = this.snapshot;
    if (!baseline) return true;
    if (baseline.path!==path || !relative(path)) return false;
    if (saved.length>MAX || !/^utf-?8$/i.test(meta.encoding)) {
      this.snapshot=undefined;
      return true;
    }
    const ending = meta.lineEnding==='crLf' ? '\r\n' : meta.lineEnding==='cr' ? '\r' : '\n';
    const expected = new TextEncoder().encode((meta.hasBom ? '\ufeff' : '') + saved.toString().replace(/\n/g,ending));
    if (expected.length>MAX) {
      this.snapshot=undefined;
      return true;
    }
    const raw = await readTextBytes(path,MAX,()=>baseline===this.snapshot).catch(()=>null);
    if (this.snapshot!==baseline || raw===null || raw.length!==expected.length) return false;
    for (let i=0;i<expected.length;i++) if (raw.charCodeAt(i)!==expected[i]) return false;
    this.snapshot={path,value:Promise.resolve(raw)};
    this.warned=false;
    return true;
  }
}
