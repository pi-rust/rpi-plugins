const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');
module.exports=async (page,file)=>{
  assert.equal(path.basename(file),'paging.bin');
  assert.equal(path.basename(path.dirname(file)),'checkout-demo');
  assert.equal(fs.realpathSync(file),file);
  const length=64*1024*1024;
  assert.equal(fs.statSync(file).size,length);
  await page.evaluate(()=>{
    const api=window.__TAURI_INTERNALS__;
    const invoke=api.invoke.bind(api);
    window.paging=[];
    api.invoke=async(command,args,options)=>{
      if (command==='fs_read_range' && args.path.endsWith('/paging.bin')) window.paging.push([args.offset,args.len]);
      return invoke(command,args,options);
    };
    window.dispatchEvent(new CustomEvent('workrpi-open',{detail:{kind:'file',path:'paging.bin'}}));
  });
  const hex=page.locator('[role=region][aria-label^="Hex view of "]');
  const shows=async marker=>page.waitForFunction(marker=>document.querySelector('[aria-label^="Hex view of "]')?.textContent.includes(marker),marker,{timeout:7500});
  await shows('PAGING START');
  assert.equal(await hex.getAttribute('aria-readonly'),'true');
  assert.equal(await page.evaluate(()=>window.workrpiEditorContext()),null);
  assert.equal(await page.evaluate(()=>window.workrpiRecovery('paging.bin')),null);
  const calls=()=>page.evaluate(()=>window.paging);
  assert.deepEqual(await calls(),[[0,65536]]);
  await hex.focus();
  await page.keyboard.press('Meta+End');
  await shows('PAGING END');
  assert((await calls()).some(([offset,len])=>offset===length-65536 && len===65536));
  for (let n=1;n<=10;n++) {
    await hex.evaluate((el,n)=>{el.scrollTop=(el.scrollHeight-el.clientHeight)*n/12;},n);
    await page.waitForFunction(n=>window.paging.length>=n+2,n,{timeout:3000});
    await page.waitForFunction(()=>!document.querySelector('[aria-label^="Hex view of "]').textContent.includes('··'),null,{timeout:3000});
  }
  await hex.evaluate(el=>{el.scrollTop=0;});
  await shows('PAGING START');
  const reads=await calls();
  assert.equal(reads.filter(([offset])=>offset===0).length,2);
  assert(reads.length<=26 && reads.every(([offset,len])=>offset%65536===0 && len===65536));
  console.log('Verified 64 MiB file, read-only keyboard end, bounded reads and reread after eviction',reads.length);
  if(process.env.WORKSPACE_PAGE_REFRESH){
    const rewrite=fs.openSync(file,'r+');
    try {assert.equal(fs.writeSync(rewrite,Buffer.from('FRESH  BYTES'),0,12,0),12);}
    finally {fs.closeSync(rewrite);}
    assert.equal(fs.statSync(file).size,length);
    await shows('FRESH  BYTES');
    assert(!(await hex.textContent()).includes('PAGING START'));
    const refreshed=await calls();
    assert(refreshed.length>reads.length && refreshed.length<=reads.length+3);
    assert(refreshed.slice(reads.length).every(([offset,len])=>offset===0 && len===65536));
    console.log('Same-size external write refreshed the visible page without scrolling');
    const replacement=path.join(path.dirname(file),'replacement.bin');
    const handle=fs.openSync(replacement,'wx');
    try {
      fs.writeSync(handle,Buffer.from('NEW INSTANCE'));
      fs.ftruncateSync(handle,length);
    } finally {fs.closeSync(handle);}
    fs.renameSync(replacement,file);
    await shows('NEW INSTANCE');
    assert(!(await hex.textContent()).includes('FRESH  BYTES'));
    assert.equal(fs.statSync(file).size,length);
    console.log('Same-size replacement invalidated the old file instance');
  }
  fs.truncateSync(file,256);
  await hex.evaluate(el=>{el.scrollTop=(el.scrollHeight-el.clientHeight)*.98;});
  await page.getByText('Read failed or file size changed',{exact:false}).first().waitFor({timeout:4000});
  assert.equal(await hex.count(),0);
  console.log('External truncation invalidated the viewer without stale pages');
};
