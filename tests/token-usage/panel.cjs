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
  const storage = new Map(), panel = new Map();
  let indexQuery = () => ({available:false,revision:0});
  let selected = null, connected;
  let query, failWrite = false, requests = 0;
  let ui = () => ({error:'denied'});
  await page.exposeFunction('invoke', async (action, args) => {
    const { key, value } = args;
    const store = args.scope === 'panel' ? panel : storage;
    try {
      switch (action) {
        case 'ui-groups': case 'ui-patch': case 'ui-clear': return await ui(action, args);
        case 'stats-history': return {value:indexQuery(args)};
        case 'observe-context': return { value: { field: 'context', value: selected && {sessionId:selected.id, local:true} } };
        case 'context-snapshot': return { value: {sessionId:selected?.id, value:null} };
        case 'observe-session': return { value: { field: 'session', value: selected } };
        case 'list-nodes': return { value: connected ?? [{ id: selected ? 'rpi-work://local' : 'a', name: 'Mac' }, { id: 'b', name: 'Other' }] };
        case 'cache-get': return { value: { found: store.has(key), value: store.get(key) } };
        case 'cache-set':
          if (failWrite) return { error: 'disk full' };
          assert.ok(Buffer.byteLength(JSON.stringify(args)) <= 16 * 1024);
          assert.ok(Buffer.byteLength(JSON.stringify(value)) <= 15 * 1024);
          assert.ok(Buffer.byteLength(key) <= 128);
          store.set(key, value);
          return { value: { stored: true } };
        case 'cache-delete': return { value: { deleted: store.delete(key) } };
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
  const remount = () => page.evaluate(html => {
    const frame = document.createElement('iframe');
    frame.setAttribute('sandbox', 'allow-scripts');
    frame.style = 'width:100%;height:880px;border:0';
    window.onmessage = event => {
      if (event.source !== frame.contentWindow || event.data.type !== 'rpi-component-ready') return;
      const { port1, port2 } = new MessageChannel();
      window.notify = (field, value) => port1.postMessage({ type:'hostState', field, value });
      port1.onmessage = async ({ data }) => {
        const reply = await window.invoke(data.action, data.arguments);
        port1.postMessage({ type: 'result', id: data.id, ...reply });
      };
      frame.contentWindow.postMessage({ type: 'rpi-component-init', protocol: 1 }, '*', [port2]);
    };
    frame.srcdoc = html;
    document.body.replaceChildren(frame);
  }, html);
  const open = () => { panel.clear(); return remount(); };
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
    return reply(args, 'initial', { entries: [entry('e', args.endMs - 10_000)] });
  };
  const select = async range => { await el(`[data-range="${range}"]`).click(); await done(); };
  await open(); await done();
  assert.equal(await count(), '2');
  assert.ok(!JSON.stringify([...storage]).includes('must not persist'));
  const before = requests;
  query = args => {
    assert.equal(args.cursor, 'initial');
    assert.equal(args.endMs - args.startMs, 168 * 3600_000);
    return reply(args, 'wide', { entries: Array.from({ length: 125 }, (_, i) =>
      entry('例'.repeat(30) + i, args.startMs + 60000)) });
  };
  await select('7d');
  assert.equal(await count(), '252');
  assert.ok(storage.size >= 6);
  assert.equal(await el('.bar').count(), 7);
  const previousRequests = requests;
  await el('#settings').click();
  assert.ok(await el('#usage-view').isHidden());
  assert.equal(await el('#collection').isVisible(),true);
  await remount(); await el('#collection').waitFor();
  assert.ok(await el('main').isHidden());
  await el('#back').click(); await done();
  assert.equal(await el('[data-range="7d"]').getAttribute('aria-pressed'), 'true');
  assert.equal(await count(), '252');
  assert.equal(requests, previousRequests);
  await el('[aria-controls="context-view"]').click();
  await remount(); await done();
  assert.equal(await el('[data-range="7d"]').getAttribute('aria-pressed'), 'true');
  assert.ok(await el('#context-view').isVisible());
  assert.equal(requests, previousRequests);
  await el('[aria-controls="usage-view"]').click();
  assert.equal(await count(), '252');
  query = args => {
    assert.equal(args.cursor, 'wide');
    assert.equal(args.endMs - args.startMs, 3600_000);
    return reply(args, 'narrow');
  };
  await select('1h');
  assert.equal(await count(), '2');
  assert.equal(requests, before + 4);
  const { promise, resolve } = Promise.withResolvers();
  query = async args => {
    assert.equal(args.cursor, 'narrow');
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
  await select('7d');
  const fullWeek = JSON.stringify([...storage]);
  query = args => {
    if (args.endMs - args.startMs > hour) {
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
  await refresh();
  assert.equal(await count(), '4');
  assert.equal(await el('.bar.missing').count(), 7);
  assert.equal(JSON.stringify([...storage]), fullWeek);
  await select('5h');
  assert.equal(await count(), '4');
  assert.equal(await el('.bar.missing').count(), 4);
  assert.match(await el('#status').textContent(), /上限/);

  // Even the short query may hit a per-session limit. Never cache a partial cursor.
  query = args => reply(args, 'limited-again', { truncated: true, reset: true,
    entries: args.endMs - args.startMs === hour ? [entry('partial', args.endMs - 500)] : [] });
  await refresh();
  assert.equal(await count(), '4');
  assert.equal(await el('.bar.missing').count(), 5);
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
  await select('7d');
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
  assert.deepEqual(await atlas.locator('.context-facts dd').allTextContents(), ['11K', '20K', '15K', '+500', '90%', '20K']);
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
  query = args => reply(args, 'context-partial', { reset: true, truncated: args.endMs - args.startMs > hour,
    entries: [0, 1, 2, 3].map(i => entry(`partial-${i}`, args.endMs - 10000 + i)) });
  await open(); await done();
  await context.click();
  await select('5h');
  assert.equal(await atlas.locator('.context-score').textContent(), '—覆盖不全');
  query = args => reply(args, 'complete-hour', { reset:true, entries:[0,1,2,3].map(i => entry(`full-${i}`,args.endMs-500+i)) });
  await select('1h');
  assert.equal(await atlas.locator('.context-score').textContent(), '65一般');
  query = args => reply(args, 'shrinking', { reset: true,
    entries: [4000, 3800, 3700, 3400].map((input, i) => ({ ...entry(`shrink-${i}`, args.endMs - 8000 + i), input })) });
  await refresh();
  assert.equal(await atlas.locator('.context-facts dd').nth(3).textContent(), '-200');
  assert.equal(await atlas.locator('.context-facts dd').nth(4).textContent(), '0%');
  assert.equal(await atlas.locator('.context-score').textContent(), '65一般');
  query = args => reply(args, 'no-context', { reset: true });
  await refresh();
  assert.equal(await cards.count(), 0);
  assert.match(await el('#context-cards').textContent(), /暂无用量记录/);
  // Empty pages must eventually yield control. A remount must neither scan
  // again nor advance a cursor without the corresponding rows.
  const pages = new Map();
  storage.clear();
  query = args => {
    const page = (pages.get(args.nodeId) || 0) + 1;
    pages.set(args.nodeId, page);
    if (page === 1) ends.set(args.nodeId, args.endMs);
    assert.equal(args.endMs, ends.get(args.nodeId));
    assert.equal(args.cursor, page === 1 ? undefined : `pending-${page-1}`);
    return reply(args, `pending-${page}`, {hasMore:page < 34,
      entries: [1,34].includes(page) ? [entry(`page-${page}`, args.endMs - 1000)] : []});
  };
  await open(); await done();
  assert.equal(await count(), '2');
  assert.ok(await el('#continue').isVisible());
  assert.equal(storage.size, 0);
  assert.deepEqual([...pages.values()], [4, 4]);
  assert.match(await el('#status').textContent(), /已读 4 页，可继续加载/);
  const atPause = requests;
  await remount(); await done();
  assert.equal(requests, atPause);
  assert.equal(await count(), '2');
  await el('#continue').click(); await done();
  assert.equal(await count(), '4');
  assert.ok(await el('#continue').isHidden());
  assert.equal(storage.get('usage-v1:a').cursor, 'pending-34');
  // Multi-chunk resumable state must survive a new webview, with no double count.
  storage.clear();
  const large = Array.from({length:128}, (_,i) => 'abc'.repeat(38) + i);
  query = args => {
    const i = args.cursor ? Number(args.cursor) + 1 : 1;
    return reply(args, String(i), {hasMore:i < 33, entries: i === 1 ? large.map(id => entry(id, args.endMs - 10)) : []});
  };
  await open(); await done();
  assert.equal(await count(), '256');
  const calls = requests;
  await remount(); await done();
  assert.equal(requests, calls);
  assert.equal(await count(), '256');
  await el('#continue').click(); await done();
  assert.equal(storage.get('usage-v1:a').cursor, '33');
  assert.equal(await count(), '256');
  await remount(); await done();
  // Four automatic pages per node, then the remaining 29 on explicit continuation.
  assert.equal(requests, calls + 2 * (33 - 4));
  assert.equal(await count(), '256');
  // An oversized unfinished result is a preview only. A stale or incomplete
  // cursor must never be committed or resumed as if all prior rows were present.
  storage.clear();
  query = args => {
    const i = Number(args.cursor ?? 0) + 1;
    return reply(args, String(i), {hasMore:true, entries:i <= 6 ?
      large.map(id => entry(i + '-' + id, args.endMs - 100)) : []});
  };
  await open(); await done();
  const oversized = requests;
  assert.ok(await el('#continue').isVisible());
  assert.equal(storage.size, 0);
  await remount(); await done();
  assert.equal(requests, oversized);
  assert.ok(await el('#continue').isHidden());
  assert.match(await el('#status').textContent(), /预览/);
  assert.equal(await el('.bar.missing').count(), 6);
  assert.equal(storage.size, 0);
  // Only a matching node may use the selected title. Remember it in this tab only.
  selected = {id:'same',title:'整理文档'};
  query = args => reply(args, 'named', {entries:[entry('n',args.endMs-100)]});
  await open(); await done();
  assert.deepEqual(await el('#sessions strong').allTextContents(), ['整理文档','same']);
  assert.ok(!JSON.stringify([...storage]).includes('整理文档'));
  selected = {id:'another',title:'新的会话'};
  const previousCalls = requests;
  await remount(); await done();
  assert.equal(requests,previousCalls);
  assert.deepEqual(await el('#sessions strong').allTextContents(), ['整理文档','same']);
  await open(); await done();
  assert.deepEqual(await el('#sessions strong').allTextContents(), ['same','same']);
  selected = null;
  // A second blur before the debounced live refresh must not acknowledge a
  // newer revision until its rows have actually been applied.
  connected = [{id:'rpi-work://local',name:'Mac'}];
  let revision = 1;
  const afters = [];
  indexQuery = args => {
    if (!args.startMs) return {available:true,revision};
    afters.push(args.after);
    const rows = Array.from({length:revision - args.after}, (_,i) => ({
      id:args.after + i + 1, timestamp:args.endMs - 50, sessionId:'same',
      value:{schemaVersion:1,model:'demo',output:1,totalTokens:1},
    }));
    return {available:true, revision, rows, nextCursor:null};
  };
  await open(); await done();
  await el('#live').click();
  await page.waitForTimeout(550); await done();
  assert.equal(await count(), '1');
  revision = 2;
  await remount(); await done();
  assert.equal(panel.get('view').revision, 1);
  await remount(); await done();
  await el('#requests:text-is("2")').waitFor();
  assert.equal(afters.at(-1),1);
  assert.equal(panel.get('view').revision, 2);
  // Local capture replaces only this computer. Remote peers keep their own rows.
  storage.clear();
  connected.push({id:'other', name:'Remote'});
  const nativeQueries = [];
  query = args => {
    nativeQueries.push(args.nodeId);
    return reply(args, 'mixed-'+nativeQueries.length, {entries:[entry('same',args.endMs-20)]});
  };
  await open(); await done();
  assert.deepEqual(nativeQueries,['other']);
  assert.equal(await count(), '3');
  assert.equal(await el('#node-options button').count(),3);
  await remount(); await done();
  assert.equal(await count(), '3');
  assert.deepEqual(nativeQueries,['other']);
  await el('#node > button').click();
  await el('#node-options button').filter({hasText:'Mac'}).click();
  assert.equal(await count(), '2');
  await el('#node > button').click();
  await el('#node-options button').filter({hasText:'Remote'}).click();
  assert.equal(await count(), '1');
  // When history is off, even an existing database must not hide native usage.
  connected.pop();
  indexQuery = args => {
    assert.ok(!args.startMs);
    return {available:true,revision:2,collection:{history:false,context:true}};
  };
  await open(); await done();
  assert.equal(await count(), '1');
  assert.deepEqual(nativeQueries,['other','rpi-work://local']);
  indexQuery = args => {
    if (args.startMs) return {available:false};
    return {available:true,revision:2};
  };
  await open(); await done();
  assert.equal(await count(),'1');
  assert.deepEqual(nativeQueries,['other','rpi-work://local','rpi-work://local']);
  // With no connected node, a local index still works and an empty window
  // does not manufacture a native query to a nonexistent client.
  connected = [];
  indexQuery = () => ({available:true,revision:3,rows:[],nextCursor:null});
  await open(); await done();
  assert.equal(await count(),'0');
  assert.equal(nativeQueries.length,3);
  // Run the actual generated device panel against a revision-checking host.
  const manifest = require('../../plugins/token-usage/plugin.json');
  const component = require('../../plugins/token-usage/panels/component.json');
  assert.equal(component.version,manifest.version);
  assert.ok(!manifest.contributions.some(c => c.slot === 'session.row.decorations'));
  const menu = manifest.contributions.find(c => c.id === 'session-cost');
  assert.equal(menu.slot, 'session.row.menu');
  assert.equal(menu.title, '查看 Token 用量');
  assert.deepEqual(menu.action, {type:'openPanel', target:'usage'});
  assert.ok(component.panels.some(p => p.id === menu.action.target));
  assert.equal(manifest.engines.work,'>=0.1.94, <0.2.0');
  assert.ok(Buffer.byteLength(html) <= 65536);
  for (const [action,capability] of Object.entries({'ui-groups':'listUiGroups','ui-patch':'patchUiItems','ui-clear':'clearUiItems'})) {
    assert.deepEqual(component.actions[action],{capability:`desktop.${capability}`,localOnly:true});
  }
  const local = 'rpi-work://local';
  connected = [{id:local,name:'Mac'},{id:'other',name:'Remote'}];
  storage.clear();
  indexQuery = () => ({available:false,revision:0});
  let options = {}, missing = false, serial = 0;
  query = args => reply(args, `page-${++serial}`, {reset:true,entries: args.nodeId === local ? [
    entry('a',args.startMs),entry('b',args.endMs-1),
    {...entry('c',args.endMs-2,'group-only'),cost:0.5},
    {...entry('d',args.endMs-3,'unknown'),cost:null,totalTokens:missing ? null : 12},
  ] : [{...entry('e',args.endMs-1),cost:999,totalTokens:999}], ...options});
  const scope = {nodeId:local,truncated:false,sessionIds:['same','unknown','absent'],groups:[
    {id:'team',sessionIds:['same','group-only']}, {id:'partial-price',sessionIds:['unknown','same']},
  ]};
  let list = () => ({value:scope}), denied, rev = 0, lookups = 0, attempts = 0, clears = 0, items = [];
  const wait = async predicate => {
    for (let i=0;i<200 && !predicate();i++) await page.waitForTimeout(20);
    assert.ok(predicate(), JSON.stringify({rev,lookups,attempts,errors}));
  };
  const batches = [];
  let rejectBatch, afterWrite;
  ui = async (action,args) => {
    if (action === 'ui-groups') {
      assert.deepEqual(args,{});
      lookups++;
      return list();
    }
    assert.equal(args.expectedRevision,rev);
    if (action === 'ui-patch') attempts++;
    else clears++;
    if (action === denied || attempts === rejectBatch && action === 'ui-patch') return {error:'permission denied'};
    if (action === 'ui-clear') {
      assert.deepEqual(args,{expectedRevision:rev});
      items = [];
    } else {
      assert.ok(args.items.length > 0 && args.items.length <= 32 && Buffer.byteLength(JSON.stringify(args)) <= 15 * 1024);
      batches.push(args.items);
      for (const item of args.items) {
        const contribution = manifest.contributions.find(c => c.id === item.id);
        assert.equal(contribution.scope,'device');
        assert.equal(contribution.slot, item.component ? 'workspace.dashboard.cards' :
          item.id === 'session-cost' ? 'session.row.menu' : 'project.group.decorations');
        if (!item.component) assert.ok(item.instance);
        const prior = items.findIndex(i => i.id === item.id && i.instance === item.instance);
        if (prior >= 0) items.splice(prior,1);
        items.push(item);
      }
    }
    assert.ok(items.length <= 256);
    const value = {count:args.items?.length ?? 0,revision:++rev};
    return afterWrite?.(action,value) ?? {value};
  };
  const find = id => items.find(item => item.id === id);
  await open(); await done(); await wait(() => rev === 1);
  assert.equal(await count(),'5');
  assert.deepEqual(items.filter(i => i.id === 'session-cost'),[{id:'session-cost',instance:'same',label:'费用 · 1h $0.02'}]);
  assert.deepEqual(items.filter(i => i.id === 'group-usage').map(i => [i.instance,i.label]),
    [['team','1h 36 Token · $0.52'],['partial-price','1h 36 Token · —']]);
  assert.equal(find('usage-metric').component.value,'48 Token · —');
  assert.equal(find('usage-metric').component.kind,'metric');
  assert.deepEqual(find('usage-trend').component.values,[12,0,0,0,0,36]);
  assert.equal(find('usage-trend').component.kind,'chart');
  await select('5h'); await wait(() => rev === 2);
  assert.deepEqual(find('usage-trend').component.values,[12,0,0,0,36]);
  assert.equal(find('session-cost').label,'费用 · 5h $0.02');
  missing = true;
  await refresh(); await wait(() => rev === 4);
  assert.ok(!find('usage-trend'));
  assert.equal(find('usage-metric').component.value,'— Token · —');
  missing = false;
  // Suppress all projections when the lookup is truncated, invalid, remote or denied.
  for (const result of [{value:{...scope,truncated:true}}, {value:{...scope,nodeId:'other'}},
      {value:{...scope,groups:[{id:'bad',sessionIds:['same','same']}]}}, {error:'permission denied'}]) {
    list = () => result;
    const before = attempts;
    await refresh(); await wait(() => !items.length);
    assert.equal(attempts,before);
    assert.equal(await count(),'5');
    list = () => ({value:scope});
    await refresh(); await wait(() => items.length);
  }
  options = {truncated:true};
  await select('1h'); await wait(() => !items.length);
  assert.equal(await el('.metric > span').first().textContent(),'已统计 Token');
  options = {};
  denied = 'ui-patch';
  const tried = attempts;
  await refresh(); await wait(() => attempts > tried);
  assert.equal(items.length,0);
  assert.equal(await count(),'5');
  denied = undefined;
  // A session change starts a new lookup. The old response may arrive last.
  const late = Promise.withResolvers(), initial = lookups;
  list = () => late.promise;
  await refresh(); await wait(() => lookups > initial);
  list = () => ({value:{...scope,groups:[],sessionIds:['group-only']}});
  await page.evaluate(() => window.notify('session',{id:'group-only'}));
  await wait(() => items.length);
  const applied = rev;
  late.resolve({value:scope});
  await page.waitForTimeout(100);
  assert.equal(rev,applied);
  assert.equal(find('session-cost').instance,'group-only');
  assert.ok(!find('group-usage'));
  // During live updates identical keys use a single patch. A revoked write cannot leave old costs.
  await el('#live').click(); await wait(() => rev > applied);
  assert.equal(rev, applied+1);
  await el('#live').click();
  denied = 'ui-patch';
  await refresh(); await wait(() => !items.length);
  denied = undefined;
  await refresh(); await wait(() => items.length);
  await page.evaluate(() => window.notify('context',{sessionId:'group-only',local:false}));
  await wait(() => !items.length);
  // A denied clear must block replacement, including when the selected project changes
  // without changing the session ID. Keep the panel query independent of those grants.
  list = () => ({value:scope});
  await page.evaluate(() => window.notify('context',{sessionId:'group-only',local:true}));
  await wait(() => find('group-usage'));
  const beforeClear = clears, beforePatch = attempts;
  denied = 'ui-clear';
  list = () => ({value:{...scope,groups:[]}});
  await page.evaluate(() => window.notify('session',{id:'group-only',projectId:'second'}));
  await wait(() => clears > beforeClear);
  assert.equal(attempts,beforePatch);
  assert.equal(await count(),'5');
  // Even identical keys cannot be reused while the previous project is uncleared.
  list = () => ({value:scope});
  await refresh(); await wait(() => clears > beforeClear+1);
  assert.equal(attempts,beforePatch);
  denied = undefined;
  const smallQuery = query;
  // The host applies real usage for every row, independently of panel pagination.
  connected = [{id:local,name:'Mac'}];
  const sessionIds = Array.from({length:100},(_,i) => `row-${i}`);
  const big = {nodeId:local,truncated:false,sessionIds,groups:[{id:'all',sessionIds}]};
  list = () => ({value:big});
  let lastCost = 1;
  query = args => reply(args, `page-${++serial}`, {reset:true,entries:sessionIds.map((id,i) =>
    ({...entry(id,args.endMs-i-1,id),cost:i === 99 ? lastCost : (i+1)/100}))});
  batches.length = 0;
  await refresh(); await wait(() => items.length === 103);
  assert.deepEqual(batches.map(batch => batch.length),[32,32,32,7]);
  assert.deepEqual(items.filter(i => i.id === 'session-cost'),sessionIds.map((instance,i) =>
    ({id:'session-cost',instance,label:`费用 · 1h $${((i+1)/100).toFixed(2)}`})));
  assert.equal(find('group-usage').label,'1h 1200 Token · $50.50');
  assert.equal(find('usage-metric').component.value,'1200 Token · $50.50');
  assert.deepEqual(find('usage-trend').component.values,[0,0,0,0,0,1200]);
  for (let i=0;i<3;i++) await el('#more').click();
  assert.deepEqual(await el('#sessions strong').allTextContents(),sessionIds);
  lastCost = 2;
  const prior = rev;
  await refresh(); await wait(() => rev > prior);
  assert.equal(rev,prior+1);
  assert.deepEqual(batches.at(-1).map(i => i.id),['usage-metric','group-usage','session-cost']);
  assert.equal(batches.at(-1).at(-1).label,'费用 · 1h $2.00');
  // A failed second batch must roll back the first and allow a full retry.
  list = () => ({value:{...big,truncated:true}});
  await refresh(); await wait(() => !items.length);
  list = () => ({value:big});
  rejectBatch = attempts+2;
  await refresh(); await wait(() => attempts === rejectBatch && !items.length);
  rejectBatch = undefined;
  await refresh(); await wait(() => items.length === 103);
  // An incorrect count still consumes a revision. If cleanup is denied, retry it first.
  const failedClear = clears;
  denied = 'ui-clear';
  afterWrite = (action,value) => {
    assert.equal(action,'ui-patch');
    afterWrite = undefined;
    return {value:{...value,count:items.length}};
  };
  lastCost = 3;
  await refresh(); await wait(() => clears === failedClear+1);
  const badCount = attempts;
  await refresh(); await wait(() => clears === failedClear+2);
  assert.equal(attempts,badCount);
  denied = undefined;
  lastCost = 2;
  await refresh(); await wait(() => attempts === badCount+4 && items.length === 103);
  assert.equal(find('group-usage').label,'1h 1200 Token · $51.50');
  // Same keys, different project. Clear before the next lookup returns.
  const lookup = Promise.withResolvers();
  list = () => lookup.promise;
  await page.evaluate(() => window.notify('session',{id:'group-only',projectId:'third'}));
  await wait(() => !items.length);
  lookup.resolve({value:big});
  await wait(() => items.length === 103);
  // A late successful write advances the revision but must not continue its old batch sequence.
  const held = Promise.withResolvers();
  afterWrite = (action,value) => {
    if (action === 'ui-patch') {
      afterWrite = undefined;
      return held.promise.then(() => ({value}));
    }
  };
  list = () => ({value:{...big,groups:[]}});
  await refresh(); await wait(() => items.length === 32);
  const stalled = attempts, oldLookups = lookups;
  list = () => ({value:{...big,groups:[],sessionIds:['row-99']}});
  await page.evaluate(() => window.notify('session',{id:'group-only',projectId:'fourth'}));
  await wait(() => lookups > oldLookups);
  held.resolve();
  await wait(() => items.length === 3);
  assert.equal(attempts,stalled+1);
  assert.equal(find('session-cost').instance,'row-99');
  // Long multibyte IDs hit the byte budget before the item cap. Keep all 40 groups.
  for (const prefix of ['分'.repeat(330),'g']) {
    list = () => ({value:{...big,groups:Array.from({length:40},(_,i) => ({id:prefix+i,sessionIds:['row-0']}))}});
    batches.length = 0;
    await refresh(); await wait(() => items.length === 142 && find('group-usage')?.instance === prefix+'0');
    assert.equal(find('group-usage').instance,prefix+'0');
    assert.ok(find('session-cost'));
    if (prefix === 'g') assert.equal(batches[0].length,32);
    else assert.ok(batches[0].length < 32);
  }
  // Only decorations are capped. Every published group and dashboard total uses all records.
  list = () => ({value:{...big,groups:Array.from({length:200},(_,i) => ({id:'team-'+i,sessionIds}))}});
  await refresh(); await wait(() => items.length === 256);
  assert.equal(items.filter(i => i.id === 'session-cost').length,100);
  assert.equal(items.filter(i => i.id === 'group-usage' && i.label === '1h 1200 Token · $51.50').length,154);
  assert.equal(find('usage-metric').component.value,'1200 Token · $51.50');
  const many = Array.from({length:300},(_,i) => `large-${i}`);
  list = () => ({value:{...big,sessionIds:many,groups:[{id:'large',sessionIds:many}]}});
  let offset = 0;
  query = args => {
    const ids = many.slice(offset,offset+args.limit);
    const reset = !offset;
    offset += ids.length;
    return reply(args,`large-${offset}`,{reset,hasMore:offset < many.length,
      entries:ids.map(id => entry(id,args.endMs-1,id))});
  };
  await refresh(); await wait(() => items.length === 256 && find('group-usage').instance === 'large');
  assert.equal(await count(),'300');
  assert.equal(await el('.metric > span').first().textContent(),'总 Token');
  assert.equal(items.filter(i => i.id === 'session-cost').length,253);
  assert.equal(find('group-usage').label,'1h 3600 Token · $3.00');
  assert.equal(find('usage-metric').component.value,'3600 Token · $3.00');
  assert.deepEqual(find('usage-trend').component.values,[0,0,0,0,0,3600]);
  connected = [{id:local,name:'Mac'},{id:'other',name:'Remote'}];
  query = smallQuery;
  // Only the local index contributes when capture is enabled, even with a remote namesake.
  list = () => ({value:scope});
  indexQuery = args => ({available:true,revision:2,rows:args.startMs ? [
    {id:2,timestamp:args.endMs-1,sessionId:'same',value:{schemaVersion:1,totalTokens:21,cost:0}},
  ] : []});
  rev = 0; items = [];
  await open(); await done();
  await wait(() => find('session-cost')?.label === '费用 · 采集 1h $0.00');
  assert.equal(find('usage-metric').component.value,'21 Token · $0.00');
  assert.deepEqual(find('usage-trend').component.values,[0,0,0,0,0,21]);
  assert.deepEqual(errors, []);
  console.log('PASS: 100 session menus, 256 overrides, byte limits, deltas, cleanup, retries, late replies and denied grants');
  console.log('PASS: pagination, cache, truncation, context scoring, coverage, remount and checkpoint resume');
}

(async () => {
  const engine = process.argv[2] || 'chromium';
  const browser = await playwright[engine].launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try { await test(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
