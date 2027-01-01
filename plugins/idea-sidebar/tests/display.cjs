const assert=require('node:assert/strict');
const fs=require('node:fs');
module.exports=async (page,sync,restarted)=>{
  const snapshot=()=>page.evaluate(()=>JSON.parse(window.workrpiSnapshot()));
  const file=process.env.WORKSPACE_SNAPSHOT;
  const display={font:'menlo',size:18,zoom:110,keymap:'vscode-macos'};
  const initial={files:['prices.ts'],active:'prices.ts',line:2,sizes:{left:260},visible:{},display};
  const saved=restarted?JSON.parse(fs.readFileSync(file,'utf8')):initial;
  await sync('en-US','light',saved);
  await page.waitForFunction(()=>JSON.parse(window.workrpiSnapshot()||'null')?.active==='prices.ts');
  const content=page.locator('.cm-content[contenteditable=true]').filter({hasText:'price * 2'}).first();
  await content.waitFor();
  const zoom=restarted?125:110;
  assert.deepEqual((await snapshot()).display,{...display,zoom});
  const styles=await content.evaluate(el=>{
    const cs=getComputedStyle(el);
    return {size:cs.fontSize,font:cs.fontFamily,zoom:document.documentElement.style.zoom};
  });
  assert.equal(styles.size,'18px');
  assert.match(styles.font,/^"?Menlo/i);
  assert.equal(parseFloat(styles.zoom),zoom/100);
  await sync('zh-CN','dark',{...initial,display:{size:6,font:'monaco',keymap:'intellij-macos',zoom:50}});
  await page.waitForFunction(()=>document.documentElement.lang==='zh-CN');
  assert.deepEqual((await snapshot()).display,{...display,zoom});
  if (!restarted) {
    await content.locator('.cm-line').first().click();
    await page.keyboard.press('Meta+Equal');
    await page.waitForFunction(()=>JSON.parse(window.workrpiSnapshot())?.display?.zoom===125,null,{timeout:4000});
    const state=await snapshot();
    assert.deepEqual(state.display,{...display,zoom:125});
    fs.writeFileSync(file,JSON.stringify(state),{flag:'wx',mode:0o600});
    console.log('Verified Menlo, 18 px, 110% and VS Code zoom shortcut, duplicate ignored');
  } else {
    console.log('Verified fresh service restored font, keyboard preset and changed 125% zoom');
    // This server runs with HOME and TMPDIR in the disposable profile. Use the
    // same backend call as the upstream Settings dialog and await its event.
    await page.evaluate(()=>window.__TAURI_INTERNALS__.invoke('settings_set',{
      scope:'global',key:'editor.fontSize',value:'20'}));
    await page.waitForFunction(()=>JSON.parse(window.workrpiSnapshot())?.display?.size===20);
    assert.deepEqual((await snapshot()).display,{...display,size:20,zoom:125});
    console.log('Changing size through the service retained the other display preferences');
    await page.reload();
    await page.waitForFunction(()=>window.workrpiWorkspace?.()==='ready');
    await sync('en-US','light',{...initial,display:{size:0,font:'../private',keymap:'__proto__',zoom:999,commands:['unsafe']}});
    await page.waitForFunction(()=>JSON.parse(window.workrpiSnapshot()||'null')?.active==='prices.ts');
    const clean=(await snapshot()).display;
    assert.notEqual(clean?.size,0);
    assert.notEqual(clean?.zoom,999);
    assert(!/private|proto|unsafe/.test(JSON.stringify(clean)));
    console.log('Rejected malformed preference values');
  }
};
