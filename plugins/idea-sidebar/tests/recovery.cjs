// Only deterministic fixture text crosses a fresh server and browser boundary.
const assert=require('node:assert/strict');
module.exports=async (page,restart,merge)=>{
  const path='recover.txt',base='original text\n',draft='edited before restart\n';
  const send=detail=>page.evaluate(detail=>window.dispatchEvent(new CustomEvent('workrpi-open',{detail})),detail);
  const read=path=>page.evaluate(path=>window.workrpiRecovery(path),path);
  const editor=text=>page.locator('.cm-content[contenteditable=true]').filter({hasText:text}).first();
  for (const name of ['../recover.txt','.env','/recover.txt','a/.ssh/key',null,{}]) assert.equal(await read(name),null);
  if (!restart) {
    if(process.env.WORKSPACE_MULTI_RECOVERY){
      // Scope is the disposable service profile. Normal blur-save tests keep the default.
      await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('settings_set',{
        scope:'global',key:'files.autoSave',value:'false'}));
    }
    await send({kind:'file',path,line:1});
    const content=editor('original text');
    await content.waitFor();
    assert.equal(await read(''),path);
    assert.deepEqual(JSON.parse(await read(path)),{path,clean:true});
    await content.locator('.cm-line').first().click();
    await page.keyboard.press('Meta+ArrowLeft');
    await page.keyboard.press('Shift+Meta+ArrowRight');
    await page.keyboard.type(draft.trim());
    await page.waitForFunction(()=>window.workrpiWorkspace()==='dirty');
    assert.deepEqual(JSON.parse(await read(path)),{path,base,draft});
    assert(!await page.evaluate(()=>/edited before|original text/.test(window.workrpiSnapshot()+window.workrpiEditorContext())));
    if(process.env.WORKSPACE_MULTI_RECOVERY){
      const files=[{path,base,draft}];
      for(let i=1;i<=3;i++){
        const file={path:`copy${i}.txt`,base:`original file ${i}\n`,draft:`unsaved file ${i}\n`};
        await send({kind:'file',path:file.path,line:1});
        await editor(file.base.trim()).locator('.cm-line').first().click();
        assert.equal(await read(''),file.path);
        await page.keyboard.press('Meta+ArrowLeft');
        await page.keyboard.press('Shift+Meta+ArrowRight');
        await page.keyboard.type(file.draft.trim());
        files.push(file);
      }
      const results=await page.evaluate(paths=>Promise.all(paths.map(p=>window.workrpiRecovery(p))),files.map(f=>f.path));
      assert.deepEqual(results.map(s=>JSON.parse(s)),files);
      assert(!await page.evaluate(()=>/unsaved file|edited before restart|original file/.test(window.workrpiSnapshot())));
      console.log('Verified four concurrent original and draft pairs with distinct paths');
    }
    console.log('Verified clean response, dirty buffer and content-free metadata');
    return;
  }
  const missing=process.env.WORKSPACE_RECOVERY==='missing';
  const preview={kind:'recovery',path,base,draft,...(missing?{missing:true}:{})};
  if (missing) await send({...preview,missing:'true'});
  await send({...preview,path:'../recover.txt'});
  await send({...preview,draft:'中'.repeat(4096)});
  await page.waitForTimeout(200);
  assert.equal(await page.getByText('Recover into copy',{exact:true}).count(),0);
  await send(preview);
  const button=page.getByText(merge?'Merge recovery into copy':'Recover into copy',{exact:true}).first();
  await button.waitFor({timeout:5500});
  assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'ready');
  await page.getByText(missing?'original text':'changed outside',{exact:false}).first().waitFor();
  if(missing){
    await page.getByText('Original file missing.',{exact:false}).first().waitFor();
    assert.equal(await page.getByText('Merge recovery into copy',{exact:true}).count(),0);
  }
  await page.getByText('edited before restart',{exact:false}).first().waitFor();
  await send({kind:'recoveryClose'});
  await button.waitFor({state:'hidden',timeout:4500});
  assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'ready');
  await send(preview);
  await button.click();
  const copy=editor(merge?'<<<<<<< Editor':'edited before restart');
  await copy.waitFor({timeout:5000});
  const lines=await copy.locator('.cm-line').allTextContents();
  if (merge) assert.deepEqual(lines.slice(0,7),['<<<<<<< Editor',draft.trim(),'||||||| Base',base.trim(),'=======','changed outside','>>>>>>> Disk']);
  else assert.equal(lines[0],draft.trim());
  assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'dirty');
  assert(!await page.evaluate(()=>/edited before|original text|untitled/i.test(window.workrpiSnapshot())));
  console.log('Verified read-only recovery comparison and independent',merge?'merged copy':missing?'copy after moving the original':'draft copy');
};
