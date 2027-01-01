// Runs only against the per-test checkout created by mac.py. The second writer
// is outside the browser to exercise the server's disk checks and file watcher.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

module.exports = async (page, file) => {
  assert.equal(path.basename(file), 'conflict.txt');
  assert.equal(path.basename(path.dirname(file)), 'checkout-demo');
  assert.equal(fs.realpathSync(file), file);
  assert.equal(fs.readFileSync(file, 'utf8'), 'original text\n');
  const snapshot = async name => {
    if (process.env.WORKSPACE_QA_OUTPUT) await page.screenshot({path:path.join(process.env.WORKSPACE_QA_OUTPUT, name+'.png')});
  };
  try {
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('workrpi-open', {detail:{kind:'file', path:'conflict.txt', line:1}})));
    const editor=page.locator('.cm-content[contenteditable=true]').filter({hasText:'original text'}).first();
    await editor.waitFor();
    const edit = target => target.evaluate(el=>{
      el.focus();
      const range=document.createRange();
      range.selectNodeContents(el.querySelector('.cm-line'));
      const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
      if (!document.execCommand('insertText',false,'local unsaved text')) throw Error('Fixture edit failed');
    });
    if (process.env.WORKSPACE_MERGE==='1') {
      for (const [from,to] of [['original text','普通保存'],['普通保存','original text']]) {
        const content=page.locator('.cm-content[contenteditable=true]').filter({hasText:from}).first();
        await content.locator('.cm-line').first().click();
        await page.keyboard.press('Meta+ArrowLeft');
        await page.keyboard.press('Shift+Meta+ArrowRight');
        if (from==='original text') {
          await content.evaluate((el,text)=>{
            const data=new DataTransfer();
            data.setData('text/plain',text);
            el.dispatchEvent(new ClipboardEvent('paste',{clipboardData:data,bubbles:true,cancelable:true}));
          },to);
        } else await page.keyboard.type(to);
        await page.waitForFunction(()=>window.workrpiWorkspace()==='dirty');
        if (from==='original text') await page.keyboard.press('Meta+s');
        else await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
        await page.waitForFunction(()=>window.workrpiWorkspace()==='ready',null,{timeout:6000});
        assert.equal(fs.readFileSync(file,'utf8'), to+'\n');
      }
      console.log('Chinese paste, explicit save and blur autosave refreshed the byte baseline');
    }
    await edit(editor);
    await page.waitForFunction(()=>window.workrpiWorkspace()==='dirty');
    if (process.env.WORKSPACE_LATE_WRITE) {
      // Hold the actual save RPC after the adapter has checked the file. No
      // command or reply is replaced. The external writer runs in Playwright.
      await page.evaluate(()=>{
        const api=window.__TAURI_INTERNALS__, invoke=api.invoke.bind(api);
        const trace=window.saveTrace={reads:0,commands:[],results:[]};
        api.invoke=async(command,args,options)=>{
          if(command==='doc_save' || command==='doc_autosave') {
            trace.commands.push(command);
            if(trace.commands.length===1) await new Promise(resolve=>{trace.resume=resolve;});
            const reply=await invoke(command,args,options);
            trace.results.push(reply);
            return reply;
          }
          const reply=await invoke(command,args,options);
          if(command==='fs_read_range' && args.path.endsWith('/conflict.txt')) trace.reads++;
          return reply;
        };
      });
      const mode=process.env.WORKSPACE_LATE_WRITE;
      if(mode==='auto') await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
      else await page.keyboard.press('Meta+s');
      await page.waitForFunction(()=>!!window.saveTrace.resume);
      assert.deepEqual(await page.evaluate(()=>[window.saveTrace.reads,window.saveTrace.commands]),[1,['doc_autosave']]);
      assert.equal(fs.readFileSync(file,'utf8'),'original text\n');
      fs.writeFileSync(file,'late external change\n');
      await page.evaluate(()=>window.saveTrace.resume());
      await page.waitForFunction(()=>window.saveTrace.results.length>0);
      assert.deepEqual(await page.evaluate(()=>window.saveTrace.results),[false]);
      await page.getByText('conflict.txt changed on disk',{exact:true}).first().waitFor();
      assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'dirty');
      const local=page.locator('.cm-content[contenteditable=true]').filter({hasText:'local unsaved text'}).first();
      await local.waitFor();
      assert.equal(fs.readFileSync(file,'utf8'),'late external change\n');
      console.log(mode,'save refused by Rust service after completed byte check, editor and disk preserved');
      if(process.env.WORKSPACE_SAVE_COPY) await require('./save-copy.cjs')(page,file,local);
      return;
    }
    if (process.env.WORKSPACE_REMOVAL) {
      const moved=process.env.WORKSPACE_REMOVAL==='moved';
      const auto=process.env.WORKSPACE_REMOVAL_AUTO==='1';
      assert(!fs.existsSync(file+'.moved'));
      if (moved) fs.renameSync(file,file+'.moved');
      else fs.unlinkSync(file);
      if (auto) await page.evaluate(()=>window.dispatchEvent(new Event('blur')));
      else await page.keyboard.press('Meta+s');
      await page.getByText('conflict.txt was deleted on disk',{exact:true}).first().waitFor({timeout:6000});
      const local=page.locator('.cm-content[contenteditable=true]').filter({hasText:'local unsaved text'}).first();
      const menu=async label=>{
        await local.locator('.cm-line').first().click({button:'right',position:{x:8,y:7}});
        assert.equal(await page.getByText('Reload from disk…',{exact:true}).count(),0);
        await page.getByText(label,{exact:true}).last().click({timeout:4000});
      };
      assert(!fs.existsSync(file));
      assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'dirty');
      if(process.env.WORKSPACE_SAVE_COPY) await require('./save-copy.cjs')(page,file,local,true);
      await menu('Compare with last verified original');
      const panes=page.locator('.cm-mergeViewEditor .cm-content');
      await panes.filter({hasText:'original text'}).first().waitFor({timeout:5000});
      await panes.filter({hasText:'local unsaved text'}).first().waitFor({timeout:5000});
      assert.deepEqual(await panes.evaluateAll(els=>els.map(el=>el.isContentEditable)), [false,false]);
      assert(!fs.existsSync(file));
      await page.getByText('conflict.txt',{exact:true}).first().click({timeout:4000});
      await local.waitFor({timeout:4000});
      await menu('Keep an editor copy');
      await page.waitForFunction(()=>document.activeElement?.closest('.cm-content')?.textContent.includes('local unsaved text') &&
          JSON.parse(window.workrpiSnapshot())?.active!=='conflict.txt',null,{timeout:5000});
      assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'dirty');
      assert(!await page.evaluate(()=>/local unsaved|original text|untitled/i.test(window.workrpiSnapshot())));
      await page.keyboard.press('Meta+ArrowLeft');
      await page.keyboard.type('copy only ');
      await page.locator('.cm-content').filter({hasText:'copy only local unsaved text'}).first().waitFor({timeout:4000});
      await page.getByText('conflict.txt',{exact:true}).first().click({timeout:4000});
      await local.waitFor({timeout:4000});
      assert.equal(await local.locator('.cm-line').first().textContent(),'local unsaved text');
      assert(!fs.existsSync(file));
      if (moved) assert.equal(fs.readFileSync(file+'.moved','utf8'),'original text\n');
      console.log(process.env.WORKSPACE_REMOVAL, auto?'autosave':'manual save', 'preserved missing path, verified original, unsaved buffer and independent copy');
      return;
    }
    const merge=process.env.WORKSPACE_MERGE==='1';
    const sameStamp=merge || process.env.WORKSPACE_SAME_STAMP==='1';
    const changed=sameStamp?'external text\n':'written outside the IDE\n';
    const replaceSameStamp = (file, changed) => {
      const before=fs.statSync(file,{bigint:true});
      require('node:child_process').execFileSync('python3',['-c',`
import os,sys,pathlib
src=pathlib.Path(sys.argv[1]); st=src.stat()
tmp=src.with_suffix('.incoming')
with tmp.open('xb') as target: target.write(sys.argv[2].encode())
os.utime(tmp,ns=(st.st_atime_ns,st.st_mtime_ns))
os.replace(tmp,src)
`,file,changed]);
      const after=fs.statSync(file,{bigint:true});
      assert.equal(before.size,after.size);
      assert.equal(before.mtimeNs,after.mtimeNs);
      console.log('Fixture replaced with identical byte count and nanosecond mtime');
    };
    if (sameStamp) replaceSameStamp(file,changed);
    else fs.writeFileSync(file, changed);
    if (merge) {
      const blur=()=>page.evaluate(()=>window.dispatchEvent(new Event('blur')));
      await blur();
      await page.getByText('Compare versions',{exact:true}).first().waitFor({timeout:6000});
      assert.equal(fs.readFileSync(file,'utf8'), changed);
      const copy=async target=>{
        await target.locator('.cm-line').first().click({button:'right',position:{x:8,y:7}});
        await page.getByText('Merge into copy',{exact:true}).last().click({timeout:4000});
      };
      const surface=text=>page.locator('.cm-content[contenteditable=true]').filter({hasText:text}).first();
      const lines=async target=>target.locator('.cm-line').allTextContents();
      await copy(surface('local unsaved text'));
      const marked=surface('<<<<<<< Editor');
      await marked.waitFor({timeout:6000});
      assert.deepEqual((await lines(marked)).slice(0,7),['<<<<<<< Editor','local unsaved text','||||||| Base','original text','=======','external text','>>>>>>> Disk']);
      assert.equal(fs.readFileSync(file,'utf8'),changed);
      await snapshot('merge-markers');
      const other=path.join(path.dirname(file),'other.txt');
      const original='\ufefffirst\r\n中间\r\nthird\r\n';
      fs.writeFileSync(other,original,{flag:'wx'});
      const open=path=>page.evaluate(path=>window.dispatchEvent(new CustomEvent('workrpi-open',{detail:{kind:'file',path,line:1}})),path);
      await open('other.txt');
      const otherEditor=surface('third');
      await otherEditor.waitFor();
      await edit(otherEditor);
      const outside=original.replace('third','other');
      replaceSameStamp(other,outside);
      await blur();
      await page.getByText('other.txt changed on disk',{exact:true}).first().waitFor({timeout:6000});
      await copy(otherEditor);
      const merged=surface('other');
      await merged.waitFor({timeout:6000});
      assert.deepEqual((await lines(merged)).slice(0,3),['local unsaved text','中间','other']);
      assert.equal(fs.readFileSync(other,'utf8'),outside);
      assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'dirty');
      assert(!await page.evaluate(()=>/Editor|local unsaved|中间|untitled/i.test(window.workrpiSnapshot())));
      await snapshot('merge-clean');
      await open('conflict.txt');
      await surface('local unsaved text').waitFor();
      assert.equal(fs.readFileSync(file,'utf8'),changed);
      console.log('Autosave blocked same-stamp writes, overlapping and independent edits merged into separate untitled buffers, no text in layout');
      return;
    }
    await page.keyboard.press('Meta+s');
    await page.waitForFunction(()=>document.body.innerText.includes('Compare versions') || window.workrpiWorkspace()==='ready');
    assert.equal(fs.readFileSync(file,'utf8'), changed);
    await page.getByText('Compare versions',{exact:true}).first().waitFor({timeout:6000});
    await snapshot('conflict-warning');
    assert.equal(fs.readFileSync(file,'utf8'), changed);
    assert.equal(await page.evaluate(()=>window.workrpiWorkspace()), 'dirty');
    await page.getByText('Compare versions',{exact:true}).first().click();
    const panes=page.locator('.cm-mergeViewEditor .cm-content');
    await panes.filter({hasText:changed.trim()}).first().waitFor({timeout:6000});
    await panes.filter({hasText:'local unsaved text'}).first().waitFor({timeout:6000});
    assert.deepEqual(await panes.evaluateAll(els=>els.map(el=>el.isContentEditable)), [false,false]);
    await snapshot('conflict-diff');
    assert.equal(fs.readFileSync(file,'utf8'), changed);
    assert.equal(await page.evaluate(()=>window.workrpiWorkspace()), 'dirty');
    console.log('External write survived Cmd+S, both disk and dirty editor snapshots verified');
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('workrpi-open', {detail:{kind:'file', path:'conflict.txt', line:1}})));
    const local=page.locator('.cm-content[contenteditable=true]').filter({hasText:'local unsaved text'}).first();
    const reload=async()=>{
      await local.locator('.cm-line').first().click({button:'right',position:{x:8,y:7}});
      await page.getByText('Reload from disk…',{exact:true}).last().click({timeout:4000});
      await page.getByText('Discard unsaved edits?',{exact:true}).waitFor({timeout:4000});
    };
    await reload();
    await page.keyboard.press('Escape');
    await local.waitFor();
    assert.equal(await page.evaluate(()=>window.workrpiWorkspace()), 'dirty');
    await reload();
    const latest='another writer updated this file again\n';
    fs.writeFileSync(file, latest);
    await page.getByText('Discard and reload',{exact:true}).last().click();
    await page.getByText('Contents changed. Reload cancelled.',{exact:true}).first().waitFor({timeout:4000});
    assert.equal(await page.evaluate(()=>window.workrpiWorkspace()), 'dirty');
    await local.waitFor();
    await reload();
    await page.getByText('Discard and reload',{exact:true}).last().click();
    await page.waitForFunction(()=>window.workrpiWorkspace()==='ready');
    const updated=page.locator('.cm-content[contenteditable=true]').filter({hasText:latest.trim()}).first();
    await updated.waitFor();
    assert.equal(fs.readFileSync(file,'utf8'), latest);
    console.log('Reload cancelled, concurrent write detected, explicit reload verified');
    await edit(updated);
    await page.waitForFunction(()=>window.workrpiWorkspace()==='dirty');
    fs.renameSync(file,file+'.moved');
    await page.keyboard.press('Meta+s');
    await page.getByText('conflict.txt was deleted on disk',{exact:true}).first().waitFor({timeout:6000});
    assert.equal(await page.evaluate(()=>window.workrpiWorkspace()), 'dirty');
    assert(!fs.existsSync(file));
    assert.equal(fs.readFileSync(file+'.moved','utf8'),latest);
    await local.waitFor();
    console.log('Moving the file did not recreate its missing original or discard unsaved text');
  } catch(error) {
    await snapshot('conflict-error');
    throw error;
  }
};
