// The Python fixture checks every byte after a real save. Timings are observations,
// not service-level thresholds, and include WebKit automation round trips.
const assert = require('node:assert/strict');
const {performance} = require('node:perf_hooks');
module.exports = async page => {
  const path='large-text.txt', prefix='已核对 ', end='END OF LARGE DOCUMENT';
  const changed=process.env.WORKSPACE_LAST_PAGE_CONFLICT;
  if(changed){
    await page.evaluate(()=>{
      const api=window.__TAURI_INTERNALS__, invoke=api.invoke.bind(api);
      window.guardReads=[];
      api.invoke=async (command,args,options)=>{
        const result=await invoke(command,args,options);
        if(command==='fs_read_range' && args.path.endsWith('/large-text.txt')) window.guardReads.push(args.offset);
        return result;
      };
    });
  }
  const began=performance.now();
  await page.evaluate(path=>window.dispatchEvent(new CustomEvent('workrpi-open',{
    detail:{kind:'file',path,line:1}
  })),path);
  const editor=page.locator('.cm-content[contenteditable=true]:visible').filter({hasText:'START OF LARGE DOCUMENT'}).first();
  await editor.waitFor({timeout:20000});
  const opened=performance.now();
  await editor.evaluate((el,prefix)=>{
    el.focus();
    const range=document.createRange();
    range.setStart(el.querySelector('.cm-line'),0);
    range.collapse(true);
    const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
    if(!document.execCommand('insertText',false,prefix)) throw Error('Edit failed');
  },prefix);
  await page.waitForFunction(()=>window.workrpiWorkspace()==='dirty');
  const edited=performance.now();
  assert.equal(await page.evaluate(()=>window.workrpiIdleReady()),false);
  assert.equal(await page.evaluate(path=>window.workrpiRecovery(path),path),null);
  assert(!await page.evaluate(()=>window.workrpiSnapshot().includes('已核对')));
  const seek=performance.now();
  await page.keyboard.press('Meta+End');
  await page.locator('.cm-content[contenteditable=true]:visible').filter({hasText:end}).first().waitFor({timeout:10000});
  const reached=performance.now();
  if(changed){
    const fs=require('node:fs'), files=require('node:path');
    assert.equal(fs.realpathSync(changed),changed);
    assert.equal(files.basename(changed),path);
    assert.equal(files.basename(files.dirname(changed)),'checkout-demo');
    const before=fs.statSync(changed,{bigint:true});
    assert.equal(before.size,6291456n);
    await page.waitForFunction(()=>window.guardReads.length===6);
    require('node:child_process').execFileSync('python3',['-c',`
import os,sys,pathlib
p=pathlib.Path(sys.argv[1]); st=p.stat()
with p.open('r+b') as stream:
    stream.seek(-2,2)
    assert stream.read(2)==b' \\n'
    stream.seek(-2,2)
    stream.write(b'!\\n')
os.utime(p,ns=(st.st_atime_ns,st.st_mtime_ns))`,changed]);
    const after=fs.statSync(changed,{bigint:true});
    assert.equal(after.size,before.size);
    assert.equal(after.mtimeNs,before.mtimeNs);
    if(process.env.WORKSPACE_AUTOSAVE_CONFLICT==='1') await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
    else await page.keyboard.press('Meta+s');
    await page.waitForFunction(()=>window.guardReads.length>=12,null,{timeout:20000});
    await page.waitForTimeout(500);
    const offsets=Array.from({length:6},(_,i)=>i*1024*1024);
    assert.deepEqual(await page.evaluate(()=>window.guardReads),[...offsets,...offsets]);
    assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'dirty');
    await page.keyboard.press('Meta+Home');
    await page.locator('.cm-content[contenteditable=true]:visible').filter({hasText:prefix}).first().waitFor({timeout:5000});
    console.log('Last-page equal-size equal-mtime conflict retained disk bytes and unsaved edits');
    return;
  }
  await page.keyboard.press('Meta+s');
  await page.waitForFunction(()=>window.workrpiWorkspace()==='ready',null,{timeout:20000});
  const saved=performance.now();
  assert.equal(JSON.parse(await page.evaluate(()=>window.workrpiSnapshot())).active,path);
  console.log('6 MiB text milliseconds',JSON.stringify({open:Math.round(opened-began),edit:Math.round(edited-opened),
    seekEnd:Math.round(reached-seek),save:Math.round(saved-reached)}));
};
