// The viewer can jump from the first byte to the end of a multi-GiB file.
// Bound both decoded pages and active requests. Never queue the scroll history.
type Chunk={offset:number;total:number;data:string};
const maxPages=8, concurrency=2;
export class ViewPages {
  private pages=new Map<number,Uint8Array>();
  private active=new Set<number>();
  private wanted=new Set<number>();
  private stopped=false;
  private generation=0;
  private length?:number;
  private size:number;
  private read:(offset:number,len:number)=>Promise<Chunk>;
  private publish:(pages:ReadonlyMap<number,Uint8Array>,total:number)=>void;
  private fail:()=>void;
  constructor(size:number,read:(offset:number,len:number)=>Promise<Chunk>,
      publish:(pages:ReadonlyMap<number,Uint8Array>,total:number)=>void,fail:()=>void) {
    if (!Number.isSafeInteger(size) || size<=0 || size>65536) throw RangeError();
    this.size=size; this.read=read; this.publish=publish; this.fail=fail;
  }
  show(pages:number[]) {
    if (this.stopped) return;
    this.wanted=new Set(pages.slice(0,maxPages));
    for (const page of this.wanted) {
      if (!Number.isSafeInteger(page) || page<0 || !Number.isSafeInteger(page*this.size)) {
        this.close(); this.fail(); return;
      }
      const old=this.pages.get(page);
      if (old) {this.pages.delete(page);this.pages.set(page,old);}
    }
    this.pump();
  }
  changed(path:string,event:{created:string[];modified:string[];removed:string[]}) {
    if(this.stopped) return;
    const relevant=(name:string)=>name===path || path.startsWith(name+'/');
    if(!event.modified.includes(path) && !event.created.some(relevant) && !event.removed.some(relevant)) return;
    // Keep the known length and the two in-flight slots. Responses for an old
    // generation can release their slot but cannot repopulate the cache.
    this.generation++;
    this.pages.clear();
    if(this.length!==undefined) this.publish(new Map(),this.length);
    this.pump();
  }
  close() {
    this.stopped=true;
    this.pages.clear();this.wanted.clear();
  }
  private pump() {
    if (this.stopped) return;
    for (const page of this.wanted) {
      if (this.active.size>=concurrency) return;
      if (this.active.has(page) || this.pages.has(page)) continue;
      this.active.add(page);
      void this.load(page);
    }
  }
  private async load(page:number) {
    const offset=page*this.size, generation=this.generation;
    try {
      const chunk=await this.read(offset,this.size);
      if (this.stopped || generation!==this.generation || !this.wanted.has(page)) return;
      if (chunk.offset!==offset || !Number.isSafeInteger(chunk.total) || chunk.total<offset ||
          (this.length!==undefined && this.length!==chunk.total) || typeof chunk.data!=='string' ||
          chunk.data.length>4*Math.ceil(this.size/3)) throw Error();
      const text=atob(chunk.data);
      if (text.length!==Math.min(this.size,chunk.total-offset)) throw Error();
      this.length=chunk.total;
      const bytes=Uint8Array.from(text,c=>c.charCodeAt(0));
      if (this.pages.size>=maxPages) {
        for (const id of this.pages.keys()) if (!this.wanted.has(id)) {this.pages.delete(id);break;}
      }
      this.pages.set(page,bytes);
      this.publish(new Map(this.pages),chunk.total);
    } catch {
      if (!this.stopped && generation===this.generation && this.wanted.has(page)) {this.close();this.fail();}
    } finally {
      this.active.delete(page);
      this.pump();
    }
  }
}
