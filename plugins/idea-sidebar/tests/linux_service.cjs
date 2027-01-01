const assert = require('node:assert/strict');
const fs = require('node:fs');
const {webkit} = require('playwright');
const [port, value] = fs.readFileSync(0,'utf8').trim().split(' ');
const url=`http://127.0.0.1:${Number(port)}/`;
(async()=>{
  const browser=await webkit.launch();
  try {
    const context=await browser.newContext();
    await context.addCookies([{url,name:'openidea_token',value,httpOnly:true,sameSite:'Strict'}]);
    const page=await context.newPage();
    page.setDefaultTimeout(12000);
    await page.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
    await page.goto(url);
    await page.waitForFunction(()=>{
      const trust=[...document.querySelectorAll('button')].find(b=>/^(Trust Project|Trust|信任项目|信任)$/i.test(b.textContent.trim()));
      trust?.click();
      return window.workrpiWorkspace?.()==='ready';
    });
    assert(await page.evaluate(()=>location.search==='' && !document.cookie.includes('openidea_token')));
    await page.evaluate(()=>window.dispatchEvent(new CustomEvent('workrpi-context',{detail:{locale:'en-US',theme:'light'}})));
    await page.waitForFunction(()=>!!window.workrpiSnapshot());
    const open=path=>page.evaluate(path=>window.dispatchEvent(new CustomEvent('workrpi-open',{detail:{kind:'file',path,line:1}})),path);
    await open('fixture.txt');
    const content=page.locator('.cm-content[contenteditable=true]').filter({hasText:'fixture line one'}).first();
    await content.locator('.cm-line').first().click();
    await page.keyboard.press('Meta+ArrowLeft');
    await page.keyboard.press('Shift+Meta+ArrowRight');
    await page.keyboard.type('saved in linux');
    await page.waitForFunction(()=>window.workrpiWorkspace()==='dirty');
    const raw=await page.evaluate(()=>window.workrpiRecovery('fixture.txt'));
    assert.equal(JSON.parse(raw).draft,'saved in linux\nsecond line\n');
    await page.keyboard.press('Control+s');
    await page.waitForFunction(()=>window.workrpiWorkspace()==='ready',null,{timeout:5000});
    await open('../denied.txt');
    await page.waitForTimeout(100);
    assert.deepEqual(await page.evaluate(()=>JSON.parse(window.workrpiSnapshot()).files),['fixture.txt']);
    const sessions=()=>page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('term_list'));
    assert.deepEqual(await sessions(),[]);
    await page.locator('[data-stripe-button=terminal]').click();
    const terminal=page.locator('.xterm-helper-textarea').first();
    await terminal.waitFor();
    const waitForTerminal=async present=>{
      const deadline=Date.now()+8000;
      do {
        const current=(await sessions()).filter(s=>s.pid>0);
        if(current.length===Number(present))return current[0];
        await page.waitForTimeout(100);
      } while(Date.now()<deadline);
      throw Error('Terminal lifecycle did not settle');
    };
    const live=await waitForTerminal(true);
    assert.equal(await page.evaluate(()=>window.workrpiIdleReady()),false);
    await terminal.focus();
    assert.equal(await page.evaluate(()=>window.workrpiExcerpt('selection')),null);
    await page.keyboard.type('test -t 0 && test -z "$OPENIDEA_WEB_TOKEN" && printf linux-pty-ok > pty-check.txt');
    await page.keyboard.press('Enter');
    await page.getByText('pty-check.txt',{exact:true}).first().waitFor();
    await terminal.focus();
    await page.keyboard.type('printf "\\033[2J\\033[Hterminal-example\\n"');
    await page.keyboard.press('Enter');
    const screen=page.locator('.xterm-screen').first();
    await screen.locator('.xterm-rows > div').first().filter({hasText:/^terminal-example/}).waitFor();
    const rect=await screen.boundingBox();
    const row=await screen.evaluate(el=>el.querySelector('.xterm-rows > div').offsetHeight);
    await page.mouse.dblclick(rect.x+18,rect.y+row/2);
    await page.waitForFunction(()=>window.workrpiExcerpt('selection')?.startsWith('Terminal selection\nterminal'));
    assert(!await page.evaluate(()=>window.workrpiSnapshot().includes('terminal-example')));
    // Only the disposable service profile is affected. Do not save on focus transfer to the PTY.
    await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('settings_set',{
      scope:'global',key:'files.autoSave',value:'false'}));
    await open('moving.txt');
    const editable=text=>page.locator('.cm-content[contenteditable=true]').filter({hasText:text}).first();
    await editable('original in Linux').locator('.cm-line').first().click();
    await page.keyboard.press('Meta+ArrowLeft');
    await page.keyboard.type('local ');
    await page.waitForFunction(()=>window.workrpiWorkspace()==='dirty');
    await terminal.focus();
    await page.keyboard.type('mv moving.txt moved.txt');
    await page.keyboard.press('Enter');
    await page.getByText('moved.txt',{exact:true}).first().waitFor();
    const local=editable('local original in Linux');
    await local.locator('.cm-line').first().click();
    await page.keyboard.press('Control+s');
    await page.getByText('moving.txt was deleted on disk',{exact:true}).first().waitFor();
    assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'dirty');
    await local.locator('.cm-line').first().click({button:'right',position:{x:8,y:7}});
    await page.getByText('Compare with last verified original',{exact:true}).last().click();
    const sides=page.locator('.cm-mergeViewEditor .cm-content');
    await sides.filter({hasText:'local original in Linux'}).first().waitFor();
    assert.deepEqual(await sides.evaluateAll(els=>els.map(el=>[el.isContentEditable,el.querySelector('.cm-line')?.textContent])),
      [[false,'original in Linux'],[false,'local original in Linux']]);
    assert(!await page.evaluate(()=>window.workrpiSnapshot().includes('original in Linux')));
    console.log('PTY rename, Ctrl+S refusal and read-only original comparison verified');
    await page.evaluate(id=>window.__TAURI_INTERNALS__.invoke('term_kill',{id}),live.id);
    await waitForTerminal(false);
    console.log('Real PTY, manual terminal selection, idle denial and terminal exit verified');
  } finally {await browser.close();}
})().catch(error=>{console.error(error.name,String(error.stack).split('\n').filter(l=>l.includes('linux_service.cjs:')).slice(0,1));process.exitCode=1;});
