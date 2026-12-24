// Run with Playwright available: node tests/token-usage/panel.cjs [chromium|webkit]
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
  const storage = new Map();
  let query, failWrite = false, requests = 0;
  await page.exposeFunction('invoke', async (action, args) => {
    const { key, value } = args;
    try {
      switch (action) {
        case 'observe-session': return { value: { field: 'session', value: { runStats: null } } };
        case 'list-nodes': return { value: [{ id: 'a', name: 'Mac' }, { id: 'b', name: 'Other' }] };
        case 'cache-get': return { value: { found: storage.has(key), value: storage.get(key) } };
        case 'cache-set':
          if (failWrite) return { error: 'disk full' };
          assert.ok(Buffer.byteLength(JSON.stringify(args)) <= 16 * 1024);
          assert.ok(Buffer.byteLength(JSON.stringify(value)) <= 15 * 1024);
          assert.ok(Buffer.byteLength(key) <= 128);
          storage.set(key, value);
          return { value: { stored: true } };
        case 'cache-delete': return { value: { deleted: storage.delete(key) } };
        case 'usage-entries':
          requests++;
          return { value: await query(args) };
        default: throw new Error(action);
      }
    } catch (error) {
      errors.push(error.message);
      return { error: error.message };
    }
  });
  const el = selector => page.frameLocator('iframe').locator(selector);
  const open = () => page.evaluate(html => {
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
    frame.srcdoc = html;
    document.body.replaceChildren(frame);
  }, html);
  const done = () => el('#refresh:enabled').waitFor();
  const refresh = async () => { await el('#refresh').click(); await done(); };
  const count = () => el('#requests').textContent();
  const entry = (entryId, timestamp, sessionId = 'same') => ({
    sessionId, entryId, timestamp, model: 'demo', provider: 'example', totalTokens: 12,
    input: 8, output: 4, cacheRead: 0, cacheWrite: 0, cost: 0.01, text: 'must not persist',
  });
  const reply = (args, nextCursor, overrides = {}) => ({ nodeId: args.nodeId, nextCursor,
    entries: [], removed: [], reset: !args.cursor, hasMore: false, ...overrides });
  const ends = new Map();
  query = args => {
    if (!args.cursor) {
      ends.set(args.nodeId, args.endMs);
      return reply(args, 'empty', { hasMore: true });
    }
    assert.equal(ends.get(args.nodeId), args.endMs);
    if (args.cursor === 'empty') return reply(args, 'more', {
      hasMore: true, entries: [entry('e', args.endMs - 10_000)],
    });
    assert.equal(args.cursor, 'more');
    return reply(args, 'initial', { entries: [entry('e', args.endMs - 10_000),
      ...Array.from({ length: 125 }, (_, i) => entry('例'.repeat(30) + i, args.startMs + 60000))] });
  };
  await open(); await done();
  assert.equal(await count(), '2');
  assert.ok(!JSON.stringify([...storage]).includes('must not persist'));
  assert.ok(storage.size >= 6);
  const before = requests;
  await el('[data-range="7d"]').click();
  assert.equal(await count(), '252');
  assert.equal(await el('.bar').count(), 7);
  await el('[data-range="1h"]').click();
  assert.equal(requests, before);
  const { promise, resolve } = Promise.withResolvers();
  query = async args => {
    assert.equal(args.cursor, 'initial');
    await promise;
    return reply(args, 'edited', { removed: [{ sessionId: 'same', entryId: 'e' }],
      entries: args.nodeId === 'a' ? [entry('e', args.endMs - 8000, 'new-owner')] : [] });
  };
  await open(); await el('#requests:text-is("2")').waitFor();
  assert.ok(await el('#refresh').isDisabled());
  resolve(); await done();
  assert.equal(await count(), '1');
  assert.match(await el('#sessions').textContent(), /new-owner/);
  const saved = JSON.stringify([...storage]);
  query = args => reply(args, 'incomplete', { reset: true, incompleteSessions: 1 });
  await refresh(); assert.equal(await count(), '1');
  assert.equal(JSON.stringify([...storage]), saved);
  failWrite = true;
  query = args => reply(args, 'lost', { reset: true, entries: [entry('other', args.endMs - 500)] });
  await refresh(); assert.equal(await count(), '2');
  assert.equal(JSON.stringify([...storage]), saved);
  failWrite = false;
  query = args => { assert.equal(args.cursor, 'edited'); return reply(args, 'complete', { reset: true }); };
  await open(); await done(); assert.equal(await count(), '0');
  assert.equal(storage.size, 2);

  // A cached week must not suppress a fresh, paginated hour after truncation.
  const hour = 3600_000;
  const week = 168 * hour;
  query = args => reply(args, 'week', { reset: true, entries: [entry('old', args.endMs - 3 * hour)] });
  await refresh();
  const fullWeek = JSON.stringify([...storage]);
  query = args => {
    if (args.endMs - args.startMs === week) {
      assert.equal(args.cursor, 'week');
      ends.set(args.nodeId, args.endMs);
      return reply(args, 'limited', { truncated: true });
    }
    assert.equal(args.endMs - args.startMs, hour);
    assert.equal(args.endMs, ends.get(args.nodeId));
    if (!args.cursor) return reply(args, 'next-hour', { hasMore: true });
    assert.equal(args.cursor, 'next-hour');
    return reply(args, 'hour', { entries: [entry('recent', args.endMs - 500)] });
  };
  await open(); await done();
  assert.equal(await count(), '2');
  assert.equal(await el('.bar.missing').count(), 0);
  assert.doesNotMatch(await el('#status').textContent(), /显示缓存|不完整|上限/);
  assert.equal(JSON.stringify([...storage]), fullWeek);
  await el('[data-range="5h"]').click();
  assert.equal(await count(), '4');
  assert.equal(await el('.bar.missing').count(), 4);
  assert.match(await el('#status').textContent(), /上限/);
  await el('[data-range="1h"]').click();

  // Even the short query may hit a per-session limit. Never cache a partial cursor.
  query = args => reply(args, 'limited-again', { truncated: true, reset: true,
    entries: args.endMs - args.startMs === hour ? [entry('partial', args.endMs - 500)] : [] });
  await refresh();
  assert.equal(await count(), '2');
  assert.equal(await el('.bar.missing').count(), 6);
  assert.match(await el('#status').textContent(), /上限/);
  assert.equal(JSON.stringify([...storage]), fullWeek);
  query = args => reply(args, 'no-data', { truncated: true, reset: true });
  await open(); await done();
  assert.equal(await count(), '—');
  assert.equal(await el('#total').textContent(), '—');
  assert.doesNotMatch(await el('#sessions').textContent(), /没有用量记录/);
  assert.equal(JSON.stringify([...storage]), fullWeek);
  storage.clear();
  query = args => args.endMs - args.startMs === week
    ? reply(args, 'cold-limit', { truncated: true })
    : reply(args, 'cold-hour', { entries: [entry('cold', args.endMs - 500)] });
  await open(); await done();
  assert.equal(await count(), '2');
  assert.equal(storage.get('usage-v1:a').cursor, 'cold-hour');
  query = args => {
    if (args.endMs - args.startMs === week) {
      assert.equal(args.cursor, 'cold-hour');
      return reply(args, 'limited-week', { truncated: true, entries: [entry('older', args.endMs - 2 * hour)] });
    }
    assert.equal(args.cursor, undefined);
    return reply(args, 'empty-hour');
  };
  await open(); await done();
  assert.equal(await count(), '0');
  assert.equal(await el('.bar.missing').count(), 0);
  await el('[data-range="7d"]').click();
  assert.equal(await count(), '2');
  assert.equal(storage.get('usage-v1:a').cursor, 'empty-hour');
  query = args => {
    assert.equal(args.cursor, 'empty-hour');
    return reply(args, 'recovered', { entries: [entry('week-ok', args.endMs - 2 * hour)] });
  };
  await refresh();
  assert.equal(await count(), '2');
  assert.equal(await el('.bar.missing').count(), 0);
  assert.doesNotMatch(await el('#status').textContent(), /上限/);
  assert.equal(storage.get('usage-v1:a').cursor, 'recovered');
  // Unordered requests, same session ID on two nodes, another model and a missing input.
  query = args => {
    const sample = (i, size, model = 'Atlas') => ({ ...entry(`sample-${i}`, args.endMs - (10 - i) * 1000),
      model, input: size * .05, cacheRead: size * .9, cacheWrite: size * .05, totalTokens: size + 4 });
    return reply(args, 'stats', { reset: true, entries: args.nodeId === 'a' ? [
      sample(3, 11500), sample(1, 10500), sample(2, 11000), sample(0, 10000),
      sample(4, 6000, 'Cedar'), { ...sample(5, 7000, 'Cedar'), cacheWrite: undefined }, sample(6, 5000, 'Cedar'),
    ] : [sample(8, 20000)] });
  };
  await refresh();
  const loaded = requests;
  const context = el('[aria-controls="context-view"]');
  const overview = el('[aria-controls="usage-view"]');
  const cards = el('.context-card');
  const atlas = cards.first();
  await context.click();
  assert.equal(await cards.count(), 2);
  assert.match(await atlas.locator('header').textContent(), /Atlas.*5 个请求 · 2 个会话/);
  assert.equal(await atlas.locator('.context-score').textContent(), '100优秀');
  assert.deepEqual(await atlas.locator('dd').allTextContents(), ['11K', '20K', '15K', '+500', '90%', '20K']);
  assert.deepEqual(await atlas.locator('.legend span:not(.dot)').allTextContents(), ['普通输入 5%', '缓存读取 90%', '缓存写入 5%']);
  assert.match(await cards.last().locator('.context-score').textContent(), /—缺少分项/);
  assert.match(await cards.last().locator('footer').textContent(), /有效 2\/3 · 0 对/);
  assert.equal(await cards.last().locator('dd').nth(3).textContent(), '—');
  assert.ok(await el('body').evaluate(body => body.scrollWidth <= body.clientWidth));
  await el('#model > button').click();
  await el('#model-options button').filter({ hasText: 'Atlas' }).click();
  assert.equal(await cards.count(), 1);
  await el('#node > button').click();
  await el('#node-options button').filter({ hasText: 'Other' }).click();
  assert.equal(await atlas.locator('.context-score').textContent(), '—样本不足');
  await overview.click();
  assert.equal(await count(), '1');
  assert.equal(requests, loaded);
  await open(); await done();
  await context.click();
  await el('[data-range="5h"]').click();
  query = args => reply(args, 'context-partial', { reset: true, truncated: args.endMs - args.startMs === week,
    entries: [0, 1, 2, 3].map(i => entry(`partial-${i}`, args.endMs - 10000 + i)) });
  await refresh();
  assert.equal(await atlas.locator('.context-score').textContent(), '—覆盖不全');
  await el('[data-range="1h"]').click();
  assert.equal(await atlas.locator('.context-score').textContent(), '65一般');
  query = args => reply(args, 'shrinking', { reset: true,
    entries: [4000, 3800, 3700, 3400].map((input, i) => ({ ...entry(`shrink-${i}`, args.endMs - 8000 + i), input })) });
  await refresh();
  assert.equal(await atlas.locator('dd').nth(3).textContent(), '-200');
  assert.equal(await atlas.locator('dd').nth(4).textContent(), '0%');
  assert.equal(await atlas.locator('.context-score').textContent(), '65一般');
  query = args => reply(args, 'no-context', { reset: true });
  await refresh();
  assert.equal(await cards.count(), 0);
  assert.match(await el('#context-cards').textContent(), /暂无用量记录/);
  assert.deepEqual(errors, []);
  console.log('PASS: pagination, cache, truncation, context scoring, missing inputs, filters and coverage');
}

(async () => {
  const engine = process.argv[2] || 'chromium';
  const browser = await playwright[engine].launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try { await test(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
