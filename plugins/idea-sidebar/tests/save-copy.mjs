// Exercise the shipped conflict action with a disposable in-memory project.
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

const source=readFileSync(new URL('../src/workrpiConflict.ts',import.meta.url),'utf8');
const adapter=`
  export const h={};
  export const document=new EventTarget(),window=new EventTarget();
  const useI18n={getState:()=>({locale:'en'})};
  const relative=path=>h.allowed && path.startsWith('project/') ? path.slice(8) : undefined;
  const root=()=>h.dir;
  const notifications=()=>({notify:m=>h.messages.push(m.title)});
  const maybeEditorService=()=>h.editor;
  const confirm=opts=>h.ask(opts);
  const toBase64=bytes=>Buffer.from(bytes).toString('base64');
  const commands={fsCreateFileBytes:(target,data)=>({target,data})};
  const call=req=>{h.writes.push(req);return h.create(req);};
  const diskBytes=target=>{h.reads.push(target);return h.read(target);};
  ${stripTypeScriptTypes(source.replace(/^import .*;$/gm,''))}`;
const {diskConflict,h,document,window}=await import('data:text/javascript;base64,'+Buffer.from(adapter).toString('base64'));
const path='project/nested/document.txt';
const limit=1024*1024;
function setup(deleted=false) {
  document.hidden=false;
  Object.assign(h,{text:{length:4,toString:()=>'中文\n😀'},dir:'project',allowed:true,messages:[],writes:[],reads:[],
    editor:{activeInput:()=>({key:'current',kind:'file',path}),onActiveInputChange:fn=>{h.change=fn;return ()=>{h.change=null;};}},
    ask:opts=>{assert.equal(opts.focusCancel,true);assert.match(opts.message,/nested\/document.txt/);return true;},
    create:()=>{},read:()=>atob(h.writes[0].data)});
  const conflict=diskConflict(1,path,deleted,()=>h.text,async()=>null,assert.fail);
  h.messages=[];
  return conflict.saveCopy.run;
}

test('copy uses only a new project-root filename and verifies every UTF-8 byte',async()=>{
  for(const deleted of [false,true]) for(const text of ['', '中文\n😀','中'+'x'.repeat(limit-3)]) {
    const run=setup(deleted);
    h.text={length:text.length,toString:()=>text};
    await run();
    assert.equal(h.writes.length,1);
    const [{target,data}]=h.writes;
    assert.match(target,/^project\/Editor-copy-[0-9a-f]{16}\.txt$/);
    assert.equal(data,Buffer.from(text).toString('base64'));
    assert.deepEqual(h.reads,[target]);
    assert.match(h.messages.at(-1),/^Verified copy/);
    assert.equal(h.change,null);
  }
});

test('refuses invalid text, stale editors, unauthorized paths or hidden documents',async()=>{
  for(const text of [null,'x\0y','\ud800','中'+'x'.repeat(limit-2),'x'.repeat(limit+1)]) {
    const run=setup();
    h.text=text===null?null:{length:text.length,toString:()=>text};
    h.ask=assert.fail;
    await run();
    assert.equal(h.writes.length,0);
  }
  for(const mutate of [()=>{h.dir='other';},()=>{h.allowed=false;},()=>{document.hidden=true;},()=>{h.editor=null;}]) {
    const run=setup(); mutate(); h.ask=assert.fail; await run(); assert.equal(h.writes.length,0);
  }
});

test('cancellation, concurrent requests, and late confirmations cannot write',async()=>{
  for(const mutate of [()=>false,()=>{h.allowed=false;},()=>{h.text=null;},()=>{h.dir='other';},()=>{h.editor=null;},
    ()=>h.change(),()=>window.dispatchEvent(new Event('workrpi-open')),
    ()=>window.dispatchEvent(new CustomEvent('workrpi-context',{detail:{resetDraft:true}})),
    ()=>document.dispatchEvent(new Event('visibilitychange'))]) {
    const run=setup();
    let finish, prompts=0;
    h.ask=()=>{prompts++;return new Promise(resolve=>{finish=resolve;});};
    const pending=run(); await run(); assert.equal(prompts,1);
    finish(mutate()!==false); await pending;
    assert.deepEqual(h.writes,[]);assert.equal(h.change,null);
  }
});

test('occupied name, failed readback or altered bytes never trigger replacement or verified status',async()=>{
  for (const failure of ['occupied','changed','unreadable','revoked','late']) {
    const run=setup();
    h.create=()=>{
      if(failure==='occupied') throw Error('already exists');
      if(failure==='revoked') h.allowed=false;
    };
    h.read=()=>{
      if(failure==='unreadable') throw Error('unreadable');
      if(failure==='late') h.change();
      return 'different';
    };
    await run();
    assert.equal(h.writes.length,1);
    assert.equal(h.reads.length,['occupied','revoked'].includes(failure)?0:1);
    if(['revoked','late'].includes(failure)) assert.deepEqual(h.messages,[]);
    else assert.match(h.messages.at(-1),/^Could not verify/);
    assert.equal(h.change,null);
  }
});
