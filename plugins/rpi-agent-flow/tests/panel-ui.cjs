// Exercise the final CSS in every packaged document. Probes use isolated DOM
// elements so disabled, focus and theme checks do not require real permissions.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
(async () => {
  const root = path.join(process.argv[2], 'panels');
  const browser = await chromium.launch();
  try {
    const panels = JSON.parse(fs.readFileSync(path.join(root, 'component.json'))).panels;
    assert.equal(panels.length, 10);
    for (const { entry } of panels) {
      const html = fs.readFileSync(path.join(root, entry), 'utf8');
      assert.ok(Buffer.byteLength(html) <= 65536);
      const page = await browser.newPage({ viewport: { width: 310, height: 740 } });
      const errors = [];
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setContent(html);
      const result = await page.evaluate(() => {
        const main = document.querySelector('main');
        const card = document.createElement('article'),
          action = document.createElement('button'),
          input = document.createElement('input');
        action.id = 'hoverProbe';
        action.textContent = '确认';
        action.className = 'primary';
        action.disabled = true;
        card.append(input, action);
        main.append(card);
        document.documentElement.style.setProperty('--accent', '#756098');
        input.focus();
        const css = getComputedStyle;
        return [
          css(card).borderRadius,
          css(action).opacity,
          css(action).borderRadius,
          css(input).borderRadius,
          css(input).outlineColor,
          css(input).outlineWidth,
        ];
      });
      assert.deepEqual(errors, [], entry);
      assert.deepEqual(result, ['10px', '0.5', '7px', '7px', 'rgb(117, 96, 152)', '2px'], entry);
      await page.evaluate(() => {
        document.documentElement.style.removeProperty('--accent');
        const btn = document.getElementById('hoverProbe');
        btn.disabled = false;
        const board = document.querySelector('#board:has(#workspace)');
        if (board) {
          board.hidden = false;
          board.prepend(btn);
        }
        for(let node=btn;node;node=node.parentElement)node.hidden=false;
        btn.style.cssText = 'position:fixed;left:5px;top:5px;z-index:999';
      });
      const probe = page.locator('#hoverProbe');
      for (const mode of ['light', 'dark']) {
        await page.evaluate((mode) => (document.documentElement.dataset.theme = mode), mode);
        await probe.hover({ timeout: 2500 });
        const [fg, bg] = await probe.evaluate((el) => [
          getComputedStyle(el).color,
          getComputedStyle(el).backgroundColor,
        ]);
        assert.notEqual(fg, bg, `${entry} primary hover ${mode}`);
      }
      await page.close();
    }
    console.log('Ten inspector documents passed shared card, control and keyboard focus checks');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
