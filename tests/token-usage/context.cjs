const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const playwright = require('playwright-core');
const html = fs.readFileSync(path.join(__dirname, '../../plugins/token-usage/panels/usage.html'), 'utf8');

async function test(browser) {
  const page = await browser.newPage({ viewport: { width: 390, height: 900 } });
  page.setDefaultTimeout(6000);
  const errors = [];
  page.on('pageerror', error => errors.push(error.message));
  await page.route('https://panel.invalid/', route => route.fulfill({
    contentType: 'text/html', body: '<body style="margin:0"></body>',
  }));
  await page.goto('https://panel.invalid/');
  const now = Date.now();
  const entry = (entryId, sessionId, seconds, size) => ({
    sessionId, entryId, timestamp: now - seconds * 1000, provider: 'example', model: 'Atlas',
    input: Math.round(size * .05), cacheRead: Math.round(size * .9),
    cacheWrite: Math.round(size * .05), totalTokens: size, cost: 0.01,
  });
  const entries = [
    entry('a1', 'session-a', 50, 10_000), entry('a2', 'session-a', 40, 10_500),
    entry('a3', 'session-a', 30, 11_000), entry('a4', 'session-a', 20, 11_500),
    entry('b1', 'session-b', 10, 8_000), entry('b2', 'session-b', 5, 8_500),
  ];
  let usageCalls = 0;
  await page.exposeFunction('invoke', async (action, args) => {
    if (action === 'observe-session') return { value: { field: 'session', value: { runStats: null } } };
    if (action === 'list-nodes') return { value: [{ id: 'a', name: 'Mac' }] };
    if (action === 'usage-entries') {
      usageCalls++;
      return { value: {
        nodeId: args.nodeId, entries, removed: [], nextCursor: 'cursor', hasMore: false,
        reset: !args.cursor, incompleteSessions: 0, skippedRecords: 0, truncated: false,
      } };
    }
    if (action === 'cache-get') return { value: { found: false } };
    if (action === 'cache-set') return { value: { stored: true } };
    if (action === 'cache-delete') return { value: { deleted: true } };
    throw new Error(action);
  });
  const el = selector => page.frameLocator('iframe').locator(selector);
  await page.evaluate(source => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.style = 'width:100%;height:880px;border:0';
    window.onmessage = event => {
      if (event.source !== frame.contentWindow || event.data.type !== 'rpi-component-ready') return;
      const { port1, port2 } = new MessageChannel();
      port1.onmessage = async ({ data }) => {
        const reply = await window.invoke(data.action, data.arguments);
        port1.postMessage({ type: 'result', id: data.id, ...reply });
      };
      frame.contentWindow.postMessage({ type: 'rpi-component-init', protocol: 1 }, '*', [port2]);
    };
    frame.srcdoc = source;
    document.body.replaceChildren(frame);
  }, html);
  await el('#refresh:enabled').waitFor();
  const beforeLive = usageCalls;
  await el('#live').click();
  assert.equal(await el('#live').getAttribute('aria-pressed'), 'true');
  await page.waitForTimeout(5_300);
  assert.ok(usageCalls > beforeLive);
  await el('#live').click();
  assert.equal(await el('#live').getAttribute('aria-pressed'), 'false');
  await el('[aria-controls="context-view"]').click();
  const card = el('.context-card');
  assert.equal(await card.count(), 1);
  assert.equal(await card.locator('.context-grade').count(), 4);
  assert.deepEqual(await card.locator('.context-performance dd').allTextContents(), ['8', '—', '—']);
  assert.match(await card.locator('.context-session').first().locator('summary').textContent(), /RPM/);
  assert.equal(await card.locator('.context-session').count(), 2);
  assert.equal(await card.locator('.session-strip').count(), 2);
  assert.equal(await card.locator('.session-request-list li').count(), 6);
  assert.equal(await card.locator('.context-grades').evaluate(element =>
    getComputedStyle(element).gridTemplateColumns.split(' ').length), 1);
  await card.locator('.context-session').first().locator('summary').click();
  assert.equal(await card.locator('.context-session').first().locator('.session-request-list').isVisible(), true);
  await page.setViewportSize({ width: 980, height: 850 });
  assert.equal(await card.locator('.context-grades').evaluate(element =>
    getComputedStyle(element).gridTemplateColumns.split(' ').length), 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  assert.deepEqual(errors, []);
  console.log('PASS: live polling, responsive score grid, session composition bars and request list');
}

(async () => {
  const engine = process.argv[2] || 'chromium';
  const browser = await playwright[engine].launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try { await test(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
