const assert=require('node:assert/strict');
module.exports=async page=>{
  const open=path=>page.evaluate(path=>window.dispatchEvent(new CustomEvent('workrpi-open',{detail:{kind:'file',path,line:1}})),path);
  const content=text=>page.locator('.cm-content[contenteditable=true]:visible').filter({hasText:text}).first();
  const choose=async(label)=>{
    await content('unit_price').locator('.cm-line').first().click({button:'right',position:{x:6,y:7}});
    await page.getByText(label,{exact:true}).last().click({timeout:5000});
  };
  const remember=async()=>{
    await open('prices.ts');
    const editor=content('subtotal - discount');
    await editor.waitFor();
    await editor.evaluate(e=>{window.priorView=e;});
    await open('check.py');
    await content('unit_price').waitFor();
  };
  const reused=async()=>{
    await open('prices.ts');
    return content('subtotal - discount').evaluate(el=>window.priorView===el);
  };
  await remember();
  assert(await reused(),'hidden view should be retained without eviction');
  await remember();
  await choose('Release inactive editor views');
  assert(!await reused(),'released view should be reconstructed');
  await remember();
  await choose('Limit inactive cache (2 views)');
  await remember();
  await open('check.ts');await content('amount: number').waitFor();
  await open('demo.c');await content('missing_name').waitFor();
  assert(!await reused(),'third inactive view must evict the oldest');
  await remember();
  await choose('Restore default cache limit (8 views)');
  await remember();
  await open('check.ts');await content('amount: number').waitFor();
  await open('demo.c');await content('missing_name').waitFor();
  assert(await reused(),'normal cache should retain the first editor again');
  assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'ready');
  console.log('Verified actual CodeMirror view reuse, release, two-view eviction and restored default');
};
