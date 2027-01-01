const assert = require('node:assert/strict');

module.exports = async (page, waitForServer) => {
  const servers = () => page.evaluate(async () => (await window.__TAURI_INTERNALS__.invoke('lsp_servers'))
    .filter(s => s.name==='workrpi-postgresql' || /^vscode-(html|css|json)-language-server$/.test(s.name))
    .map(s => [s.name, s.status, s.pid]));
  const started = new Map();
  assert.deepEqual(await servers(), []);
  for (const [kind, marker, fixed] of [
    ['html', 'Fixture', null], ['css', 'color', 'p { color: blue; }'], ['json', 'invalid', '{"value": 7}'],
    ['pgsql', 'SELECT', 'SELECT 42;'],
  ]) {
    const path = `fixture.${kind}`;
    const name = kind==='pgsql' ? 'workrpi-postgresql' : `vscode-${kind}-language-server`;
    await page.evaluate(path => window.dispatchEvent(new CustomEvent('workrpi-open', {
      detail:{kind:'file',path,line:1}
    })),path);
    const editor = page.locator('.cm-content[contenteditable=true]:visible').filter({hasText:marker}).first();
    await editor.waitFor();
    started.set(name, await waitForServer(name));
    const active = await servers();
    assert.equal(active.length, started.size);
    assert.ok(active.every(([server]) => started.has(server)));
    if (kind === 'html') {
      const button = editor.locator('span').filter({hasText:/^button$/}).first();
      await button.hover();
      await page.locator('.cm-lsp-hover:visible').filter({hasText:/button/i}).first().waitFor();
      await page.mouse.move(10,10);
      console.log('HTML documentation appeared on real editor hover');
      continue;
    }
    await page.waitForFunction(path => {
      const report=window.workrpiExcerpt('diagnostics');
      return report?.startsWith(path+' · ') && report.includes('L1 error:');
    },path);
    await editor.evaluate((el, text) => {
      el.focus();
      const range = document.createRange();
      range.selectNodeContents(el.querySelector('.cm-line'));
      const selection = window.getSelection();
      selection.removeAllRanges();
      selection.addRange(range);
      if (!document.execCommand('insertText', false, text)) throw Error('Editor correction rejected');
    }, fixed);
    await page.waitForFunction(()=>window.workrpiWorkspace()==='dirty');
    await page.keyboard.press('Meta+s');
    await page.waitForFunction(path => JSON.parse(window.workrpiSnapshot())?.active === path &&
      window.workrpiWorkspace()==='ready' && window.workrpiExcerpt('diagnostics')===null, path);
    console.log(name,'diagnostic quoted and cleared after editor correction');
  }
  await page.waitForTimeout(6500);
  const active = await servers();
  assert.equal(active.length, 4);
  for (const [name, pid] of started) assert.deepEqual(active.find(s=>s[0]===name),[name,'ready',pid]);
  console.log('Four language processes started on demand and survived two heartbeats');
};
