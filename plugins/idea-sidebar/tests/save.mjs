// Run the shipped adapter with deterministic project and byte-range replies.
import { readFileSync } from 'node:fs';
import { stripTypeScriptTypes } from 'node:module';
import assert from 'node:assert/strict';
import test from 'node:test';
const source = readFileSync(new URL('../src/workrpiSave.ts', import.meta.url), 'utf8');
const adapter = stripTypeScriptTypes(source
  .replace("import { call, commands } from './platform/ipc';", `
    export const commands = {fsReadRange:(path,offset,len)=>({path,offset,len})};
    const call = query=>commands.read(query);`)
  .replace("import { relative } from './workrpiPaths';", 'const relative = path=>commands.allowed && path==="file";'));
const {DiskBaseline, commands, diskBytes} = await import('data:text/javascript;base64,'+Buffer.from(adapter).toString('base64'));
const max = 1024*1024;
const reply = text => ({offset:0,total:Buffer.byteLength(text),data:Buffer.from(text).toString('base64')});
const serve = text => {
  commands.allowed = true;
  commands.read = query => {
    assert.deepEqual(query,{path:'file',offset:0,len:max});
    return reply(text);
  };
};
const meta={encoding:'utf-8',lineEnding:'crLf',hasBom:true};

test('repeated saves require the right BOM, line ending and exact new bytes', async()=>{
  const guard = new DiskBaseline();
  serve('\ufeff初稿\r\n');
  guard.capture('file','utf-8','初稿\n');
  assert.equal(await guard.base('file'),'初稿\n');
  for (const text of ['修订','完成']) {
    assert(await guard.permits('file',assert.fail));
    for (const wrong of ['\ufeff'+text+'\n',text+'\r\n','\ufeff外部\r\n']) {
      serve(wrong);
      assert.equal(await guard.verify('file',text+'\n',meta),false);
    }
    serve('\ufeff'+text+'\r\n');
    assert(await guard.verify('file',text+'\n',meta));
    assert.equal(await guard.base('file'),text+'\n');
  }
});

test('missing or mismatched base, moved file and stale replies cannot authorize saving', async()=>{
  const guard = new DiskBaseline();
  serve('new');
  for (const origin of ['dirty','clean']) {
    guard.capture('file','utf-8','old',origin);
    let warnings = 0;
    for (let i=0;i<2;i++) assert.equal(await guard.permits('file',()=>warnings++),false);
    assert.equal(warnings,1);
    assert.equal(await guard.base('file'),null);
  }
  guard.capture('file','utf-8','new');
  assert.equal(await guard.permits('other',()=>{}),false);
  const pending = guard.permits('file',assert.fail);
  guard.capture('file','utf-8','new');
  assert.equal(await pending,false);
  commands.read = () => {commands.allowed=false; return reply('new');};
  assert.equal(await guard.permits('file',()=>{}),false);
});

test('reject binary, invalid UTF-8, truncated, offset and oversized replies', async()=>{
  serve('a'.repeat(max));
  assert.equal((await diskBytes('file')).length,max);
  for (const bad of [reply('a'.repeat(max+1)),reply('\0'),{...reply('a'),offset:1},
                     {...reply('a'),total:3},{...reply('a'),data:'/w=='}]) {
    commands.read=()=>bad;
    const guard=new DiskBaseline();
    guard.capture('file','utf-8','a');
    assert.equal(await guard.base('file'),null);
    assert.equal(await guard.permits('file',()=>{}),false);
  }
});

test('multi-page UTF-8 saves verify every byte, including split code points and late-page replacements',async()=>{
  const guard=new DiskBaseline();
  const text='a'.repeat(max-1)+'中😀last';
  let bytes=Buffer.from(text), offsets=[];
  commands.allowed=true;
  commands.read=({offset,len})=>{
    assert.equal(len,max);offsets.push(offset);
    return {offset,total:bytes.length,data:bytes.subarray(offset,offset+len).toString('base64')};
  };
  await assert.rejects(diskBytes('file'),/Invalid size/);
  offsets=[];
  guard.capture('file','utf-8',text);
  assert.equal(await guard.base('file'),text);
  assert.deepEqual(offsets,[0,max]);
  assert(await guard.permits('file',assert.fail));
  bytes[bytes.length-1]^=1;
  let warnings=0;
  assert.equal(await guard.permits('file',()=>warnings++),false);
  assert.equal(warnings,1);
  const format={encoding:'utf-8',lineEnding:'lf',hasBom:false};
  assert.equal(await guard.verify('file',text,format),false);
  bytes=Buffer.from(text+'!');
  assert(await guard.verify('file',text+'!',format));
  assert.equal(await guard.base('file'),text+'!');
});

test('interrupted, truncated, mismatched or stale multi-page reads stop without authorizing a save',async()=>{
  const text='z'.repeat(max*2+4), encoded=btoa('z'.repeat(max));
  for(const kind of ['truncated','length','offset','denied','replaced','io']) {
    commands.allowed=true;
    let reads=0;
    const guard=new DiskBaseline();
    commands.read=({offset})=>{
      reads++;
      if(!offset) return {offset,total:text.length,data:encoded};
      if(kind==='io') throw Error('read failed');
      if(kind==='denied') commands.allowed=false;
      if(kind==='replaced') guard.capture('file','utf-8',text,'dirty');
      return {offset:kind==='offset'?0:offset,total:kind==='length'?text.length-1:text.length,
        data:kind==='truncated'?btoa('z'):encoded};
    };
    guard.capture('file','utf-8',text);
    assert.equal(await guard.base('file'),null);
    assert.equal(await guard.permits('file',()=>{}),false);
    assert.equal(reads,2);
  }
});

test('eight MiB boundary uses eight bounded requests and rejects a growing file',async()=>{
  const text='x'.repeat(8*max), encoded=btoa('x'.repeat(max));
  let total=text.length, offsets=[];
  commands.allowed=true;
  commands.read=({offset,len})=>{
    offsets.push(offset);assert.equal(len,max);
    return {offset,total,data:encoded};
  };
  const guard=new DiskBaseline();
  guard.capture('file','utf-8',text);
  assert.equal(await guard.base('file'),text);
  assert.deepEqual(offsets,Array.from({length:8},(_,i)=>i*max));
  offsets=[];total++;
  let warned=false;
  assert.equal(await guard.permits('file',()=>{warned=true;}),false);
  assert(warned);assert.deepEqual(offsets,[0]);
  offsets=[];
  guard.capture('file','utf-8',text+'x');
  assert.equal(await guard.base('file'),null);
  assert.deepEqual(offsets,[]);
});
