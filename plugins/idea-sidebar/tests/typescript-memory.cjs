// Exercise the upstream Settings UI against the disposable profile only.
const assert = require('node:assert/strict');

module.exports = async (page, waitForServer, restarted) => {
  const name='typescript-language-server';
  const value=()=>page.evaluate(async name=>{
    const settings=await window.__TAURI_INTERNALS__.invoke('settings_get');
    return settings.languageServers?.[name]?.initializationOptions?.maxTsServerMemory ?? null;
  },name);
  await page.setViewportSize({width:1320,height:940});
  await page.waitForFunction(()=>document.documentElement.lang.startsWith('en') && !!window.workrpiSnapshot());
  assert.equal(await value(),null);
  if (!restarted) {
    for (const cancel of [true,false]) {
      await page.keyboard.press('Meta+Shift+a');
      const query=page.getByRole('combobox',{name:'Search query'});
      await page.waitForFunction(()=>document.activeElement?.getAttribute('aria-controls')==='se-results');
      await query.press('Meta+a');
      await page.keyboard.type('Language Servers',{delay:40});
      await page.locator('#se-results').filter({hasText:'Language Servers…'}).waitFor();
      await query.press('Enter');
      await page.getByLabel('Filter languages',{exact:true}).first().fill(name);
      await page.locator(`button[data-tool="${name}"]`).first().click();
      const startup=page.getByRole('button',{name:'Startup',exact:true});
      if (await startup.getAttribute('aria-expanded')==='false') await startup.click();
      const config=page.getByLabel('Initialization options',{exact:true});
      await config.fill('[]');
      assert.equal(await config.getAttribute('aria-invalid'),'true');
      await config.fill('{"maxTsServerMemory":512}');
      assert.equal(await config.getAttribute('aria-invalid'),null);
      await page.getByRole('button',{name:cancel?'Cancel':'OK',exact:true}).last().click();
      await config.waitFor({state:'hidden'});
      assert.equal(await value(),cancel?null:512);
    }
    console.log('Settings rejected invalid JSON shape, cancelled the first change and saved the second');
  }
  await page.evaluate(()=>window.dispatchEvent(new CustomEvent('workrpi-open',{detail:{kind:'file',path:'check.ts',line:1}})));
  await waitForServer(name);
  await page.waitForFunction(()=>{
    const issue=window.workrpiExcerpt('diagnostics');
    return issue?.startsWith('check.ts · ') && issue.includes('L1 error:');
  });
  assert(!windowHasLimit(await page.evaluate(()=>window.workrpiSnapshot())));
  assert.equal(await value(),restarted?null:512);
  console.log(restarted?'Fresh profile retained default limits':'Verified TypeScript diagnostic with private settings');
};

function windowHasLimit(snapshot) {
  return /maxTsServerMemory|initializationOptions|languageServers/.test(snapshot);
}
