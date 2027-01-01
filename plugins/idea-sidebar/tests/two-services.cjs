// Each server has its own sandbox, HOME and browser cookie store. The two
// endpoints arrive only on stdin and must never appear in assertion messages.
const {webkit}=require('playwright');
const assert=require('node:assert/strict');
const fs=require('node:fs');
const linked=process.argv[2]==='linked';
const endpoints=fs.readFileSync(0,'utf8').trim().split('\n');
assert.equal(endpoints.length,2);

async function workspace(browser,endpoint) {
  const [port,token]=endpoint.split(' ');
  const url=`http://127.0.0.1:${Number(port)}/`;
  const context=await browser.newContext({viewport:{width:1120,height:840}});
  await context.addCookies([{url,name:'openidea_token',value:token,httpOnly:true,sameSite:'Strict'}]);
  await context.route('**/*',route=>route.request().url().startsWith(url)?route.continue():route.abort());
  const page=await context.newPage();
  page.setDefaultTimeout(15000);
  await page.goto(url);
  await page.waitForFunction(()=>{
    [...document.querySelectorAll('button')].find(b=>/^(Trust Project|Trust|信任项目|信任)$/i.test(b.textContent.trim()))?.click();
    return window.workrpiWorkspace?.()==='ready';
  });
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('workrpi-context',{detail:{locale:'en-US',theme:'light'}})));
  await page.waitForFunction(()=>document.documentElement.lang.startsWith('en') && !!window.workrpiSnapshot());
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('workrpi-open',{detail:{kind:'file',path:'shared.txt',line:1}})));
  await page.locator('.cm-content[contenteditable=true]').filter({hasText:'original text'}).first().waitFor();
  assert.equal(await page.evaluate(()=>document.cookie.includes('openidea_token')),false);
  return page;
}
async function edit(page,value) {
  const content=page.locator('.cm-content[contenteditable=true]').filter({hasText:'original text'}).first();
  await content.evaluate((el,text)=>{
    el.focus();
    const range=document.createRange();
    range.selectNodeContents(el.querySelector('.cm-line'));
    const sel=window.getSelection();sel.removeAllRanges();sel.addRange(range);
    if(!document.execCommand('insertText',false,text)) throw Error('Fixture edit failed');
  },value);
  await page.waitForFunction(()=>window.workrpiWorkspace()==='dirty');
  await page.locator('.cm-content[contenteditable=true]').filter({hasText:value}).first().waitFor();
}
(async()=>{
  const browser=await webkit.launch();
  try {
    const [primary,other]=await Promise.all(endpoints.map(endpoint=>workspace(browser,endpoint)));
    await edit(primary,'primary edit');
    await edit(other,'linked edit');
    for (const page of [primary,other]) assert.equal(await page.evaluate(()=>window.workrpiWorkspace()),'dirty');
    await primary.keyboard.press('Meta+s');
    await primary.waitForFunction(()=>window.workrpiWorkspace()==='ready');
    await other.keyboard.press('Meta+s');
    if(linked) {
      await other.waitForFunction(()=>window.workrpiWorkspace()==='ready');
      for(const page of [primary,other]) assert.equal(await page.getByText('Compare versions',{exact:true}).count(),0);
      console.log('Two live services saved different edits at the same relative path in separate Git worktrees');
    } else {
      await other.getByText('Compare versions',{exact:true}).first().click();
      const panes=other.locator('.cm-mergeViewEditor .cm-content');
      for(const text of ['primary edit','linked edit']) await panes.filter({hasText:text}).first().waitFor();
      assert.deepEqual(await panes.evaluateAll(els=>els.map(el=>el.isContentEditable)),[false,false]);
      assert.equal(await other.evaluate(()=>window.workrpiWorkspace()),'dirty');
      console.log('Second service preserved its unsaved edits and compared both versions of the shared path');
    }
    for(const page of [primary,other]) assert(!await page.evaluate(()=>/primary edit|linked edit/.test(window.workrpiSnapshot())));
  } finally {await browser.close();}
})();
