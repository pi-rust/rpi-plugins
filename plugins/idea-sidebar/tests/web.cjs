// Real bundled server and web assets. Test credentials are read only from stdin.
const {webkit} = require('playwright');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const [port, token] = fs.readFileSync(0,'utf8').trim().split(' ');
const url = `http://127.0.0.1:${Number(port)}/`;
(async () => {
  const browser = await webkit.launch();
  try {
    const context = await browser.newContext({viewport:{width:900,height:760}});
    await context.addCookies([{url,name:'openidea_token',value:token,httpOnly:true,sameSite:'Strict'}]);
    const page = await context.newPage();
    page.setDefaultTimeout(15000);
    await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
    const begun=Date.now();
    await page.goto(url);
    await page.waitForFunction(()=>{
      const trust=[...document.querySelectorAll('button')].find(b=>/^(Trust Project|Trust|信任项目|信任)$/i.test(b.textContent.trim()));
      trust?.click();
      return window.workrpiWorkspace?.()==='ready';
    });
    console.log('Workspace ready in', Date.now()-begun, 'ms');
    const sync = (locale,theme,resume) => page.evaluate(detail=>window.dispatchEvent(new CustomEvent('workrpi-context',{detail})),{locale,theme,resume});
    // Playwright checks the predicate synchronously. Await each server response first.
    const waitForServer = async name => {
      const deadline = Date.now()+15000;
      do {
        const active = await page.evaluate(async () => (await window.__TAURI_INTERNALS__.invoke('lsp_servers'))
          .map(s => [s.name, s.status, s.pid]));
        const server = active.find(s => s[0]===name && s[1]==='ready' && Number.isInteger(s[2]) && s[2]>1);
        if (server) return server[2];
        await page.waitForTimeout(100);
      } while (Date.now()<deadline);
      throw Error(`${name} did not reach ready with a process ID`);
    };
    if (process.env.WORKSPACE_TS_MEMORY==='1') {
      await sync('en-US','light');
      await require('./typescript-memory.cjs')(page,waitForServer,process.env.WORKSPACE_RESTART==='1');
      return;
    }
    const language = ['rust_std', 'rust', 'go', 'java', 'kotlin', 'dart', 'flutter'].find(id=>process.env['WORKSPACE_'+id.toUpperCase()]==='1');
    if (language) {
      await sync('en-US','light');
      await page.waitForFunction(()=>!!window.workrpiSnapshot());
      await require('./native-languages.cjs')(page, waitForServer, language);
      return;
    }
    if (process.env.WORKSPACE_WEB_LANGUAGES==='1') {
      await sync('en-US','light');
      await page.waitForFunction(()=>!!window.workrpiSnapshot());
      await require('./web-languages.cjs')(page, waitForServer);
      return;
    }
    if (process.env.WORKSPACE_LARGE_TEXT==='1') {
      await sync('en-US','light');
      await page.waitForFunction(()=>!!window.workrpiSnapshot());
      await require('./large-text.cjs')(page);
      return;
    }
    if (process.env.WORKSPACE_PAGES) {
      await sync('en-US','light');
      await page.waitForFunction(()=>!!window.workrpiSnapshot());
      await require('./pages.cjs')(page,process.env.WORKSPACE_PAGES);
      return;
    }
    if (process.env.WORKSPACE_CACHE==='1') {
      await sync('en-US','light');
      await page.waitForFunction(()=>!!window.workrpiSnapshot());
      await require('./cache.cjs')(page);
      return;
    }
    if (process.env.WORKSPACE_SPLIT==='1') {
      await require('./split.cjs')(page,sync,process.env.WORKSPACE_RESTART==='1',async()=>{
        const fresh=await browser.newContext({viewport:{width:1380,height:940}});
        await fresh.addCookies([{url,name:'openidea_token',value:token,httpOnly:true,sameSite:'Strict'}]);
        const tab=await fresh.newPage();
        await tab.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
        tab.setDefaultTimeout(15000);
        await tab.goto(url);
        return tab;
      });
      return;
    }
    if (process.env.WORKSPACE_DISPLAY==='1') {
      await require('./display.cjs')(page,sync,process.env.WORKSPACE_RESTART==='1');
      return;
    }
    if (process.env.WORKSPACE_RECOVERY) {
      await sync('en-US','light');
      await page.waitForFunction(()=>!!window.workrpiSnapshot());
      await require('./recovery.cjs')(page,process.env.WORKSPACE_RESTART==='1',process.env.WORKSPACE_RECOVERY==='merge');
      return;
    }
    if(process.env.WORKSPACE_TREE_FIXTURE) {
      await sync('en-US','light');
      await page.waitForFunction(()=>!!window.workrpiSnapshot());
      const open=target=>page.evaluate(path=>window.dispatchEvent(new CustomEvent('workrpi-open',{
        detail:{kind:'file',path,line:2}
      })),target);
      await open('prices.ts');
      const editor=page.locator('.cm-content[contenteditable=true]').filter({hasText:'subtotal - discount'}).first();
      await editor.waitFor();
      await page.waitForFunction(()=>JSON.parse(window.workrpiEditorContext())?.line===2);
      await open(path.join(process.env.WORKSPACE_TREE_FIXTURE,'prices.ts'));
      await open('../checkout-demo/prices.ts');
      await page.waitForTimeout(180);
      assert.equal(await page.getByText('primaryOnly',{exact:false}).count(),0);
      const layout=await page.evaluate(()=>JSON.parse(window.workrpiSnapshot()));
      assert.deepEqual(layout.files,['prices.ts']);
      assert.equal(layout.active,'prices.ts');
      await editor.locator('.cm-line').first().click();
      await page.keyboard.press('Meta+ArrowLeft');
      await page.keyboard.type('// Linked save ');
      await page.waitForFunction(()=>window.workrpiWorkspace()==='dirty');
      await page.keyboard.press('Meta+s');
      await page.waitForFunction(()=>window.workrpiWorkspace()==='ready');
      return;
    }
    if(process.env.WORKSPACE_DRAFTS==='1') {
      await sync('en-US','light');
      await page.waitForFunction(()=>!!window.workrpiSnapshot() && document.documentElement.lang.startsWith('en'));
      await require('./drafts.cjs')(page);
      return;
    }
    if(process.env.WORKSPACE_REVIEW==='1') {
      await sync('en-US','light');
      await page.waitForFunction(()=>!!window.workrpiSnapshot());
      await require('./review.cjs')(page);
      return;
    }
    if(process.env.WORKSPACE_CONFLICT_FIXTURE) {
      await sync('en-US','light');
      await require('./conflicts.cjs')(page, process.env.WORKSPACE_CONFLICT_FIXTURE);
      return;
    }
    if(process.env.WORKSPACE_RESTART==='1') {
      const prior=JSON.parse(fs.readFileSync(process.env.WORKSPACE_SNAPSHOT,'utf8'));
      await sync('zh-CN','dark',prior);
      await page.waitForFunction(()=>JSON.parse(window.workrpiSnapshot()||'null')?.active==='prices.ts');
      await page.locator('.cm-activeLine').filter({hasText:'price * 2'}).first().waitFor();
      const restored=await page.evaluate(()=>JSON.parse(window.workrpiSnapshot()));
      assert.deepEqual(restored.files,prior.files);
      assert.equal(restored.line,prior.line);
      assert.deepEqual(restored.sizes,prior.sizes);
      assert.equal(await page.evaluate(async()=>(await window.__TAURI_INTERNALS__.invoke('term_list')).length),0);
      console.log('Fresh server restored metadata, rejected prior cookie and did not replay terminal tasks');
      return;
    }
    await sync('zh-CN','dark',null);
    await page.waitForFunction(()=>document.documentElement.lang==='zh-CN' && document.documentElement.dataset.theme==='dark');
    await page.waitForFunction(()=>!!window.workrpiSnapshot());
    const open = kind => page.evaluate(kind=>window.dispatchEvent(new CustomEvent('workrpi-open',{
      detail:{kind,path:'prices.ts',line:2}
    })),kind);
    const snapshot=async name=>{
      if (process.env.WORKSPACE_QA_OUTPUT) await page.screenshot({path:path.join(process.env.WORKSPACE_QA_OUTPUT,name+'.png')});
    };
    assert.equal(await page.evaluate(()=>window.workrpiIdleReady()),true);
    const metadata=()=>page.evaluate(()=>JSON.parse(window.workrpiEditorContext()));
    assert.equal(await metadata(),null);
    await open('file');
    await page.locator('.cm-activeLine').filter({hasText:'price * 2'}).first().waitFor();
    await page.waitForFunction(()=>JSON.parse(window.workrpiSnapshot()).active==='prices.ts');
    const state=await page.evaluate(()=>JSON.parse(window.workrpiSnapshot()));
    assert.deepEqual(state.files,['prices.ts']);assert.equal(state.line,2);
    assert(!JSON.stringify(state).includes('discount'));
    assert.deepEqual(await metadata(),{path:'prices.ts',line:2,column:1,selection:null,dirty:false,readOnly:false});
    if(process.env.WORKSPACE_SNAPSHOT) fs.writeFileSync(process.env.WORKSPACE_SNAPSHOT,JSON.stringify(state),{flag:'wx',mode:0o600});
    assert.equal(await page.evaluate(()=>window.workrpiExcerpt('selection')),null);
    await page.evaluate(()=>{
      for(const path of ['../outside','.rpi/local.json','/absolute','a/../../escape','.env.local']) {
        window.dispatchEvent(new CustomEvent('workrpi-open',{detail:{kind:'file',path}}));
      }
    });
    assert.deepEqual(await page.evaluate(()=>JSON.parse(window.workrpiSnapshot()).files),state.files);
    await snapshot('web-editor');
    await sync('en-US','light');
    await page.waitForFunction(()=>document.documentElement.lang.startsWith('en') && document.documentElement.dataset.theme==='light');
    console.log('Verified project metadata, line number, Chinese/dark and English/light');
    await page.keyboard.press('Meta+a');
    await page.waitForFunction(()=>window.workrpiExcerpt('selection')?.includes('price * 2'));
    assert.equal(await page.evaluate(()=>window.workrpiExcerpt('unrecognized')),null);
    assert.deepEqual((await metadata()).selection,[1,8]);
    assert(!JSON.stringify(await metadata()).includes('subtotal'));
    const selection = () => page.evaluate(()=>window.workrpiExcerpt('selection'));
    async function review(pane, note, cancel=false) {
      await pane.locator('.cm-line').first().click({button:'right',position:{x:8,y:7}});
      await page.getByText('WorkrPi review note…',{exact:true}).first().click({timeout:4000});
      const field=page.locator('textarea[aria-label^="prices.ts · "]');
      await field.fill('注'.repeat(1400));
      await page.getByText(/limit the entire excerpt/).waitFor({timeout:3000});
      await field.fill(note);
      await field.press(cancel?'Escape':'Meta+Enter');
      await field.waitFor({state:'hidden'});
    }
    const noteField=page.locator('textarea[aria-label^="prices.ts · "]');
    async function keyboardReview(initial='') {
      await page.keyboard.press('Meta+Shift+a');
      const query=page.getByRole('combobox',{name:'Search query'});
      await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-controls')==='se-results');
      await query.press('Meta+a');
      await page.keyboard.type('workrpi',{delay:45});
      await page.locator('#se-results').filter({hasText:'WorkrPi review note…'}).waitFor({timeout:4000});
      await query.press('Enter');
      if (initial===null) {
        await page.getByText('Select a quotable passage in source or a diff.',{exact:true}).first().waitFor({timeout:4000});
        assert.equal(await noteField.count(),0);
        return;
      }
      await noteField.waitFor({timeout:4000});
      assert.equal(await noteField.inputValue(),initial);
      assert(await noteField.evaluate(el=>document.activeElement===el));
    }
    const resetDraft=()=>page.evaluate(()=>window.dispatchEvent(new CustomEvent('workrpi-context',{detail:{resetDraft:true}})));
    const source=page.locator('.cm-content[contenteditable=true]').filter({hasText:'price * 2'}).first();
    const original=await selection();
    assert.match(original,/^prices\.ts · L1–L8\n/);
    await keyboardReview();
    await noteField.fill('组字测试');
    for (const key of ['Enter','Escape']) {
      const untouched=await noteField.evaluate((el,key)=>el.dispatchEvent(new KeyboardEvent('keydown',{
        bubbles:true, cancelable:true, key, metaKey:key==='Enter', isComposing:true,
      })),key);
      assert(untouched);
      assert(await noteField.isVisible());
    }
    await noteField.dispatchEvent('compositionstart');
    await noteField.press('Meta+Enter');
    await noteField.press('Escape');
    assert.equal(await noteField.inputValue(),'组字测试');
    await noteField.dispatchEvent('compositionend');
    await noteField.press('Meta+Enter');
    await noteField.waitFor({state:'hidden'});
    assert.equal(await selection(),original+'\n\nReview note\n组字测试');
    await keyboardReview('组字测试');
    await noteField.fill('Do not carry into the next session');
    await resetDraft();
    await noteField.waitFor({state:'hidden',timeout:3000});
    await source.focus();
    assert.equal(await selection(),original);
    await source.locator('.cm-line').first().click({button:'right',position:{x:8,y:7}});
    const stale=page.getByText('WorkrPi review note…',{exact:true}).first();
    await stale.waitFor();
    await resetDraft();
    await stale.click();
    assert.equal(await noteField.count(),0);
    console.log('Find Action, synthetic composition guards and session reset of saved, pending and stale notes passed');
    await review(source,'Check rounding.\n核对小数位。');
    const annotated=original+'\n\nReview note\nCheck rounding.\n核对小数位。';
    assert.equal(await selection(),annotated);
    assert(!await page.evaluate(()=>window.workrpiSnapshot().includes('rounding')));
    await review(source,'Discard this edit',true);
    assert.equal(await selection(),annotated);
    const room=4096-Buffer.byteLength(original+'\n\nReview note\n');
    await review(source,'x'.repeat(room));
    assert.equal(Buffer.byteLength(await selection()),4096);
    await review(source,'');
    assert.equal(await selection(),original);
    await review(source,'Temporary');
    await page.keyboard.press('ArrowLeft');
    await page.keyboard.press('Meta+a');
    assert.equal(await selection(),original);
    console.log('Line selection, multilingual note, byte limit, cancellation and reselection passed');
    await page.keyboard.press('ArrowLeft');
    await keyboardReview(null);
    const editor = page.locator('.cm-editor .cm-content[contenteditable=true]').filter({hasText:'price * 2'}).first();
    await editor.evaluate(el=>{
      el.focus();
      const range=document.createRange();range.setStart(el.querySelector('.cm-line'),0);range.collapse(true);
      const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
      if (!document.execCommand('insertText',false,'// WorkrPi save test '))throw Error('Edit failed');
    });
    assert.equal(await page.evaluate(()=>window.workrpiIdleReady()),false);
    await snapshot("edited");
    await page.waitForFunction(()=>window.workrpiWorkspace()==='dirty');
    const pending=await page.evaluate(()=>window.workrpiSnapshot());
    assert(!pending.includes('WorkrPi save test'));
    assert.equal((await metadata()).dirty,true);
    await page.waitForTimeout(2100);
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('workrpi-open',
      {detail:{kind:'file',path:'check.ts',line:1,follow:true}})));
    await page.waitForTimeout(160);
    assert.equal(await page.evaluate(()=>JSON.parse(window.workrpiSnapshot()).active),'prices.ts');
    assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'dirty');
    assert.deepEqual(JSON.parse(pending).files,['prices.ts']);
    await page.keyboard.press('Meta+s');
    await snapshot("saved");
    await page.waitForFunction(()=>window.workrpiWorkspace()==='ready');
    assert.equal((await metadata()).dirty,false);
    console.log('editor save and content-free cursor, selection and dirty metadata verified');
    await open('diff');
    for(const width of [900,380,900]){
      await page.setViewportSize({width,height:760});
      await page.waitForFunction(()=>{
        const compact=innerWidth<620;
        const panes=[...document.querySelectorAll(compact?'.cm-content':'.cm-mergeViewEditors .cm-content')].filter(el=>{
          if(el.getBoundingClientRect().right<=0)return false;
          if (!el.offsetWidth) return false;
          for(let n=el;n;n=n.parentElement){
            const s=getComputedStyle(n);
            if(s.visibility==='hidden'||Number(s.opacity)===0)return false;
          }
          return true;
        });
        if(compact)return document.visibilityState==='visible' && panes.length===1 && panes[0].textContent.includes('subtotal - discount;') && document.body.innerText.includes('return subtotal;');
        return document.visibilityState==='visible'&&panes.length===2&&panes[0].textContent.includes('return subtotal;')&&panes[1].textContent.includes('subtotal - discount;');
      });
      assert.equal(await metadata(),null);
      await snapshot('web-diff-'+width);
    }
    const panes=page.locator('.cm-mergeViewEditor .cm-content');
    const left=panes.filter({hasText:'return subtotal;'}).first();
    const right=panes.filter({hasText:'return subtotal - discount;'}).first();
    await left.click();
    await page.keyboard.press('Meta+a');
    await page.waitForFunction(()=>window.workrpiExcerpt('selection')?.includes('prices.ts · Diff'));
    const beforeReview=await selection();
    assert.match(beforeReview,/^prices\.ts · Diff \(left\) · L1–L7\n/);
    await review(left,'Check old behavior');
    assert.equal(await selection(),beforeReview+'\n\nReview note\nCheck old behavior');
    await keyboardReview('Check old behavior');
    await noteField.press('Escape');
    await noteField.waitFor({state:'hidden'});
    assert.equal(await selection(),beforeReview+'\n\nReview note\nCheck old behavior');
    await right.click();
    await page.keyboard.press('Meta+a');
    await page.waitForFunction(()=>window.workrpiExcerpt('selection')?.startsWith('prices.ts · Diff (right) · L1–L8'));
    assert(!(await selection()).includes('Check old behavior'));
    console.log('Source and Diff selections, notes, split/unified/split layout passed');
    await page.setViewportSize({width:1040,height:820});
    await page.locator('[data-stripe-button=terminal]').click();
    const input=page.locator('.xterm-helper-textarea').first();
    await input.waitFor();
    const liveTerminal=()=>page.evaluate(async()=>{
      const sessions=await window.__TAURI_INTERNALS__.invoke('term_list');
      return sessions.some(s=>s.pid>0);
    });
    for(let n=0;n<80 && !(await liveTerminal());n++) await page.waitForTimeout(100);
    assert(await liveTerminal(),'expected a running terminal process');
    assert.equal(await page.evaluate(()=>window.workrpiIdleReady()),false);
    console.log('Idle eligibility denied with unsaved edits and a live terminal');
    await snapshot('terminal');
    await input.focus();
    assert.equal(await metadata(),null);
    assert.equal(await selection(),null,'An empty terminal selection must not return a previous Diff');
    await page.keyboard.type('test -z "$OPENIDEA_WEB_TOKEN" && printf works > workspace-check.txt');
    await page.keyboard.press('Enter');
    await page.getByText('workspace-check.txt',{exact:true}).first().waitFor();
    console.log('Project tree received the external file creation');
    await page.keyboard.type('printf "\\033[2J\\033[Hterminal-example\\n"');
    await page.keyboard.press('Enter');
    const screen=page.locator('.xterm-screen').first();
    await screen.locator('.xterm-rows > div').first().filter({hasText:/^terminal-example/}).waitFor();
    const box=await screen.boundingBox();
    const row=await screen.evaluate(el=>el.querySelector('.xterm-rows > div')?.offsetHeight || 16);
    await page.mouse.dblclick(box.x+18,box.y+row/2);
    await snapshot('terminal-picked');
    await page.waitForFunction(()=>window.workrpiExcerpt('selection')?.startsWith('Terminal selection\nterminal'),null,{timeout:4000});
    assert.match(await selection(),/^Terminal selection\nterminal(?:-example)?$/);
    assert(!await page.evaluate(()=>window.workrpiSnapshot().includes('terminal-example')));
    await page.mouse.click(box.x+18,box.y+row*2);
    assert.equal(await selection(),null);
    await page.keyboard.press('Meta+f');
    await page.keyboard.type('terminal-example');
    await page.keyboard.press('Enter');
    assert.equal(await selection(),null,'A terminal search result must not be quoted');
    await page.keyboard.press('Escape');
    await input.focus();
    assert.equal(await selection(),null);
    console.log('Only a manual terminal selection was returned and no output was persisted');
    await page.locator('[data-stripe-button=terminal]').click();
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('workrpi-open',{detail:{kind:'file',path:'demo.c'}})));
    await page.locator('.cm-content').filter({hasText:'missing_name'}).first().waitFor();
    await waitForServer('clangd');
    await page.waitForFunction(()=>[...document.querySelectorAll('.cm-content span')].some(el=>
      el.textContent==='missing_name' && (getComputedStyle(el).textDecorationStyle==='wavy' || /lint|error|diagnostic/i.test(el.className))));
    console.log('clangd ready and undeclared symbol diagnostic visible');
    await page.waitForFunction(()=>window.workrpiExcerpt('diagnostics')?.includes('missing_name'));
    await snapshot('lsp');
    console.log('Verified selected diagnostics');
    for (const [path, server, fixed] of [
      ['check.ts','typescript-language-server','export const amount: number = 7;'],
      ['check.py','pyright','unit_price: int = 7'],
    ]) {
      await page.evaluate(path=>window.dispatchEvent(new CustomEvent('workrpi-open',{detail:{kind:'file',path,line:1}})),path);
      const source=page.locator('.cm-content[contenteditable=true]').filter({hasText:'invalid'}).first();
      await source.waitFor();
      try {
        await waitForServer(server);
        await page.waitForFunction(file=>{
          const report=window.workrpiExcerpt('diagnostics');
          return report?.startsWith(file+' · ') && report.includes('L1 error:');
        },path);
      } catch (error) {
        console.log('Language status',await page.evaluate(async()=> (await window.__TAURI_INTERNALS__.invoke('lsp_servers')).map(s=>[s.name,s.status])));
        await snapshot('failed-'+path);
        throw error;
      }
      await snapshot('diagnostic-'+path);
      await source.evaluate((el,text)=>{
        el.focus();
        const range=document.createRange();
        range.selectNodeContents(el.querySelector('.cm-line'));
        const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
        if (!document.execCommand('insertText',false,text)) throw Error('Could not correct the fixture');
      },fixed);
      await page.waitForFunction(()=>window.workrpiWorkspace()==='dirty');
      await page.keyboard.press('Meta+s');
      await page.waitForFunction(()=>window.workrpiWorkspace()==='ready' && window.workrpiExcerpt('diagnostics')===null);
      console.log(server,'reported the type error, accepted the fix and cleared the diagnostic');
    }
    if (process.env.WORKSPACE_TEST_PROGRAM) {
      const result=await page.evaluate(async program=>{
        const invoke=window.__TAURI_INTERNALS__.invoke;
        try {
          const session=await invoke('debug_start',{config:{name:'Fixture',adapter:'lldb-dap',request:'launch',program,
            args:[],cwd:program.slice(0,program.lastIndexOf('/')),env:{},extraJson:JSON.stringify({stopOnEntry:true})}});
          try {return (await invoke('debug_threads',{session})).length>0?'ready':'no-thread';}
          finally {await invoke('debug_stop',{session});}
        } catch(e){return String(e?.message??e).slice(0,120);}
      },process.env.WORKSPACE_TEST_PROGRAM);
      console.log('debugger', result);
      if(result!=='ready')throw new Error('Debug target did not stop at entry');
    }
    await page.close();
    const second=await browser.newContext({viewport:{width:900,height:760}});
    await second.addCookies([{url,name:'openidea_token',value:token,httpOnly:true,sameSite:'Strict'}]);
    const other=await second.newPage();
    await other.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
    other.setDefaultTimeout(15000);
    await other.goto(url);
    await other.waitForFunction(()=>window.workrpiWorkspace?.()==='ready');
    await other.evaluate(saved=>window.dispatchEvent(new CustomEvent('workrpi-context',{detail:{locale:'en-US',theme:'light',resume:saved}})),{
      ...state,files:['../denied','.env','README.md',...state.files],sizes:{...state.sizes,left:260}});
    await other.waitForFunction(()=>JSON.parse(window.workrpiSnapshot()||'null')?.active==='prices.ts');
    const restored=await other.evaluate(()=>JSON.parse(window.workrpiSnapshot()));
    assert.deepEqual(restored.files.sort(),['README.md','prices.ts']);assert.equal(restored.line,2);assert.equal(restored.sizes.left,260);
    const terminalCount=await other.evaluate(async()=> (await window.__TAURI_INTERNALS__.invoke('term_list')).length);
    await other.evaluate(()=>window.dispatchEvent(new CustomEvent('workrpi-context',{detail:{
      locale:'zh-CN',theme:'dark',resume:{files:['demo.c'],active:'demo.c',sizes:{left:500},visible:{bottom:'terminal'}}
    }})));
    await other.waitForFunction(()=>document.documentElement.lang==='zh-CN');
    assert.equal(await other.evaluate(()=>JSON.parse(window.workrpiSnapshot()).active),'prices.ts');
    assert.equal(await other.evaluate(async()=>(await window.__TAURI_INTERNALS__.invoke('term_list')).length),terminalCount);
    console.log('Fresh browser restored project tabs, cursor and sizes, rejected restricted paths and duplicate resume');
    const follow = (file, line) => other.evaluate(detail=>window.dispatchEvent(new CustomEvent('workrpi-open',{detail})),
      {kind:'file', path:file, line, follow:true});
    const active = ()=>other.evaluate(()=>JSON.parse(window.workrpiSnapshot()).active);
    await other.evaluate(()=>document.activeElement?.blur());
    await follow('tests/prices.test.ts',1);
    await other.waitForFunction(()=>JSON.parse(window.workrpiSnapshot()).active==='tests/prices.test.ts');
    assert.equal(await other.evaluate(()=>document.activeElement?.matches('.cm-content')),false);
    await follow('prices.ts',4);
    await other.waitForFunction(()=>JSON.parse(window.workrpiSnapshot()).active==='prices.ts' && JSON.parse(window.workrpiSnapshot()).line===4);
    const selected=other.locator('.cm-content').filter({hasText:'price * 2'}).first();
    await selected.click();
    await follow('demo.c',1);
    await other.waitForTimeout(160);
    assert.equal(await active(),'prices.ts');
    await other.keyboard.press('Meta+a');
    await other.waitForTimeout(2100);
    await follow('demo.c',1);
    await follow('../demo.c',1);
    await follow('.env',1);
    await follow('check.ts',-2);
    await other.waitForTimeout(160);
    assert.equal(await active(),'prices.ts');
    console.log('Passive navigation followed a file and line without focus, manual input and selection took priority');
  } finally { await browser.close(); }
})();
