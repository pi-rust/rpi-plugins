import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import test from 'node:test';
import assert from 'node:assert/strict';
const source=readFileSync(new URL('../src/workrpiPages.ts',import.meta.url),'utf8');
const {ViewPages}=await import('data:text/javascript;base64,'+Buffer.from(stripTypeScriptTypes(source)).toString('base64'));
const tick=()=>new Promise(r=>setImmediate(r));
const chunk=(offset,total=800)=>({offset,total,data:btoa('12345678'.slice(0,total-offset))});
test('the ninth page evicts the oldest while visible pages stay available',async()=>{
  let reads=0, latest;
  const view=new ViewPages(8,async offset=>{reads++;return chunk(offset);},pages=>{latest=pages;assert(pages.size<=8);},assert.fail);
  for (let i=0;i<12;i++){view.show([i]);await tick();}
  assert.equal(latest.size,8);assert(!latest.has(0));
  view.show([11,10]);await tick();assert.equal(reads,12);
  view.show([0]);await tick();assert.equal(reads,13);
  assert(latest.has(0) && latest.has(11));
});
test('two reads maximum, only the last viewport survives, no callbacks after close',async()=>{
  const pending=[];let events=0;
  const view=new ViewPages(8,offset=>new Promise((resolve,reject)=>pending.push({offset,resolve,reject})),()=>events++,assert.fail);
  view.show([0,1]);for(let i=2;i<=99;i++)view.show([i]);
  assert.equal(pending.length,2);
  pending[0].reject(Error());pending[1].resolve(chunk(8));await tick();
  assert.equal(events,0);assert.equal(pending.length,3);assert.equal(pending[2].offset,792);
  view.close();pending[2].resolve(chunk(792));await tick();assert.equal(events,0);
});
test('size changes, invalid offsets and malformed payloads stop reads without publishing bytes',async()=>{
  for(const next of [chunk(8,799),chunk(7),{...chunk(8),data:'x'}, {...chunk(8),data:btoa('tiny')},chunk(8,3),{...chunk(8),data:'A'.repeat(128)}]){
    let failure=0,events=0;
    const view=new ViewPages(8,async offset=>offset?next:chunk(0),()=>events++,()=>failure++);
    view.show([0]);await tick();view.show([1]);await tick();view.show([2]);await tick();
    assert.equal(failure,1);assert.equal(events,1);
  }
});

test('matching changes invalidate cached bytes and reject late pages without extra concurrent reads',async()=>{
  const pending=[], visible=[];
  const view=new ViewPages(8,offset=>new Promise((resolve,reject)=>pending.push({resolve,reject,offset})),
    pages=>visible.push([...pages.keys()]),assert.fail);
  const change=(fields)=>view.changed('/repo/sub/a.bin',{created:[],modified:[],removed:[],...fields});
  view.show([0,1,2]);
  pending[0].resolve(chunk(0));await tick();
  assert.equal(pending.length,3);
  change({modified:['/repo/sub/b.bin','/repo/sub']});
  change({removed:['/repo/s']});
  assert.deepEqual(visible,[[0]]);
  change({modified:['/repo/sub/a.bin']});
  assert.deepEqual(visible.at(-1),[]);
  for(let i=0;i<20;i++) change({created:['/repo/sub/a.bin']});
  assert.equal(pending.length,3);
  const before=visible.length;
  pending[1].reject(Error());pending[2].resolve(chunk(16));await tick();
  assert.equal(visible.length,before);
  assert.deepEqual(pending.slice(3).map(p=>p.offset),[0,8]);
  pending[3].resolve(chunk(0));await tick();
  assert.deepEqual(visible.at(-1),[0]);
  change({removed:['/repo/sub']});
  assert.deepEqual(visible.at(-1),[]);
  view.close();
  const closed=visible.length;
  change({modified:['/repo/sub/a.bin']});pending[4].reject(Error());await tick();
  assert.equal(visible.length,closed);
});
