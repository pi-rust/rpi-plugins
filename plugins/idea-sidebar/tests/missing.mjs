// Exercise the actual missing-file actions without an IDE, network or filesystem writes.
import {readFileSync} from 'node:fs';
import {stripTypeScriptTypes} from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';

const source=readFileSync(new URL('../src/workrpiConflict.ts',import.meta.url),'utf8');
const code=stripTypeScriptTypes(source.replace(/^import .*;$/gm,'')
  .replace("await import('./features/vcs/diffInput')", 'await harness.diff()'));
const adapter=`
  export const harness={};
  const useI18n={getState:()=>({locale:'en'})};
  const relative=path=>harness.allowed && path==='project/document.txt';
  const notifications=()=>({notify:message=>harness.messages.push(message.title)});
  const maybeEditorService=()=>({openInput:input=>harness.comparisons.push(input)});
  ${code}`;
const {diskConflict,harness}=await import('data:text/javascript;base64,'+Buffer.from(adapter).toString('base64'));
const tick=()=>new Promise(resolve=>setImmediate(resolve));
const limit=1024*1024;
function setup() {
  Object.assign(harness,{allowed:true, messages:[], comparisons:[], copies:[], text:'local', original:'base',
    diff:()=>({diffInput:input=>input})});
  const {actions}=diskConflict(1,'project/document.txt',true,()=>harness.text,
    async()=>harness.original,async text=>harness.copies.push(text));
  assert.deepEqual(actions.map(a=>a.label),['Compare with last verified original','Keep an editor copy']);
  return actions.map(a=>async()=>{a.run(); await tick();});
}

test('verified original has a distinct label and copy uses only the current editor text',async()=>{
  const [compare,copy]=setup();
  harness.original='';
  harness.text='中'+'x'.repeat(limit-3);
  await compare();
  const [input]=harness.comparisons;
  assert.deepEqual(input.left,{type:'text',label:'Last verified original',text:''});
  assert.equal(input.right.text,harness.text);
  assert.equal(input.skipReopen,true);
  await copy();
  assert.deepEqual(harness.copies,[harness.text]);
  assert.equal(harness.messages.length,1);
});

test('unverified or oversized original never substitutes an empty disk file',async()=>{
  for(const original of [null,undefined,'中'+'x'.repeat(limit-2)]) {
    const [compare,copy]=setup();
    harness.original=original;
    await compare();
    assert.deepEqual(harness.comparisons,[]);
    assert.match(harness.messages.at(-1),/No verified original/);
    await copy();
    assert.deepEqual(harness.copies,['local']);
  }
});

test('closed, oversized or unauthorized editor data cannot be copied or compared',async()=>{
  for(const change of [{text:null},{text:'中'+'x'.repeat(limit-2)},{text:'x'.repeat(limit+1)},{allowed:false}]) {
    const [compare,copy]=setup();
    Object.assign(harness,change);
    await compare(); await copy();
    assert.deepEqual(harness.comparisons,[]);
    assert.deepEqual(harness.copies,[]);
  }
});

test('replacement and revocation invalidate both the pending original and late diff import',async()=>{
  for(const stage of ['original','diff']) for(const change of [{text:'changed'},{allowed:false}]) {
    const [compare]=setup();
    let finish;
    const delayed=new Promise(resolve=>{finish=resolve;});
    if(stage==='original') harness.original=delayed;
    else harness.diff=()=>delayed;
    await compare();
    Object.assign(harness,change);
    finish(stage==='original'?'original':{diffInput:input=>input});
    await tick();
    assert.deepEqual(harness.comparisons,[]);
    assert.deepEqual(harness.copies,[]);
    assert.equal(harness.messages.length,1);
  }
});
