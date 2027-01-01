// Only use the per-run checkout and the filename in the actual confirmation.
const assert=require('node:assert/strict');
const fs=require('node:fs');
const path=require('node:path');

module.exports=async(page,file,local,missing=false)=>{
  const root=path.dirname(file);
  assert.equal(path.basename(root),'checkout-demo');
  assert.equal(path.basename(file),'conflict.txt');
  const dialog=page.getByText('Save an editor copy?',{exact:true});
  const create=page.getByRole('button',{name:'Create copy',exact:true});
  async function request(){
    await local.locator('.cm-line').first().click({button:'right',position:{x:8,y:7}});
    await page.getByText('Save editor copy…',{exact:true}).last().click();
    await dialog.waitFor();
    const message=await page.getByText(/^Save the editor text of conflict\.txt as /).innerText();
    const [,name]=message.match(/^Save the editor text of conflict\.txt as (Editor-copy-[0-9a-f]{16}\.txt) in the project root/);
    const target=path.join(root,name);
    assert(!fs.existsSync(target));
    return target;
  }
  for(const reset of [false,true]) {
    const target=await request();
    if(reset) await page.evaluate(()=>window.dispatchEvent(new CustomEvent('workrpi-context',{detail:{resetDraft:true}})));
    else await page.keyboard.press('Escape');
    await dialog.waitFor({state:'hidden'});
    assert(!fs.existsSync(target));
  }
  const taken=await request();
  fs.writeFileSync(taken,'already taken\n',{flag:'wx'});
  await create.click();
  await page.getByText(`Could not verify ${path.basename(taken)}. Check the destination.`,{exact:true}).first().waitFor();
  assert.equal(fs.readFileSync(taken,'utf8'),'already taken\n');
  if(missing) {
    const link=await request();
    fs.symlinkSync('conflict.txt',link);
    await create.click();
    await page.getByText(`Could not verify ${path.basename(link)}. Check the destination.`,{exact:true}).first().waitFor();
    assert.equal(fs.readlinkSync(link),'conflict.txt');
    assert(!fs.existsSync(file));
    const changed=await request();
    await page.evaluate(name=>{
      const api=window.__TAURI_INTERNALS__,invoke=api.invoke.bind(api);
      api.invoke=async(command,args,options)=>{
        const reply=await invoke(command,args,options);
        if(command==='fs_create_file_bytes' && args.path.endsWith('/'+name)) {
          api.invoke=invoke;
          await new Promise(resolve=>{window.resumeCopy=resolve;});
        }
        return reply;
      };
    },path.basename(changed));
    await create.click();
    await page.waitForFunction(()=>!!window.resumeCopy);
    assert.equal(fs.readFileSync(changed,'utf8'),'local unsaved text\n');
    fs.writeFileSync(changed,'replaced after create\n');
    await page.evaluate(()=>window.resumeCopy());
    await page.getByText(`Could not verify ${path.basename(changed)}. Check the destination.`,{exact:true}).first().waitFor();
    assert.equal(fs.readFileSync(changed,'utf8'),'replaced after create\n');
    assert.equal(await page.getByText(`Verified copy ${path.basename(changed)}`,{exact:true}).count(),0);
    console.log('Dangling link refused and post-create replacement preserved without false success');
  }
  const saved=await request();
  await create.click();
  await page.getByText(`Verified copy ${path.basename(saved)}`,{exact:true}).first().waitFor();
  assert.equal(fs.readFileSync(saved,'utf8'),'local unsaved text\n');
  if(missing) assert(!fs.existsSync(file));
  else assert.equal(fs.readFileSync(file,'utf8'),'late external change\n');
  assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'dirty');
  assert.equal(await local.locator('.cm-line').first().textContent(),'local unsaved text');
  assert(!await page.evaluate(()=>/local unsaved text|late external change/.test(window.workrpiSnapshot())));
  console.log('Verified cancellation, context reset, occupied filename refusal and new UTF-8 copy with original edits intact');
};
