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
  const unnamed = 'ff001122-1234-4123-8123-123456789abc';
  const entries = [
    entry('a1', 'session-a', 50, 10_000), entry('a2', 'session-a', 40, 10_500),
    entry('a3', 'session-a', 30, 11_000), entry('a4', 'session-a', 20, 11_500),
    entry('b1', unnamed, 10, 8_000), entry('b2', unnamed, 5, 8_500),
  ];
  let usageCalls = 0;
  const context = { sessionId: 'session-a', local: true, tokens: 12000, window: 20000,
    estimated: true, threshold: 16000, percent: 60 };
  const snapshot = { schemaVersion: 1, provider: 'example', model: 'Atlas', observedAt: now,
    inputTokens: 11500, outputTokens: 100, cacheRead: 10350, latencyMs: 2000, ttftMs: 125, outputTps: 50,
    turns: 4, toolResults: 2, skippedBlocks: 1,
    estimatedTokens: {system: 2100, project: 385, skills: 1320, memory: 515, toolDescriptions: 88, user: 500, assistant: 2000, fileReads: 3500, toolResults: 3100, toolCalls: 300} };
  let delay, published = snapshot, emptyIndex = false;
  let reads = 0, collection = null;
  const indexCalls = [];
  await page.exposeFunction('invoke', async (action, args) => {
    if (action === 'ui-groups') return { error: 'denied' };
    if (action === 'stats-settings') {
      collection = {history:args.history,context:args.context};
      return {value:{stored:true}};
    }
    if (action === 'stats-history') {
      if (args.extension !== 'rpi-context') errors.push('invalid extension');
      if (!args.startMs) return {value:{available:!!collection,revision:0,collection}};
      indexCalls.push(args);
      if (emptyIndex) return {value:{available:true,revision:3,rows:[],nextCursor:null}};
      const id = args.after ? 3 : args.cursor ? 2 : 1;
      const nextCursor = id===1 ? {id:1, at:now-2000, revision:2} : null;
      const value = {schemaVersion:1, model:'Local',provider:'example',input:90,cacheRead:10,
        cacheWrite:0,output:25,totalTokens:125,latencyMs:500,ttftMs:50*id,outputTps:50,failed:false};
      return {value:{available:true,revision:Math.max(2,id),rows:[{id,timestamp:now-(3-id)*1000,
        sessionId:'session-a',value}],nextCursor}};
    }
    if (action === 'observe-session') return { value: { field: 'session', value: {id:'session-a', title:'检查日志', runStats:null} } };
    if (action === 'observe-context') return { value: { field: 'context', value: context } };
    if (action === 'tool-definitions') return { value: {sessionId:'session-a', count:5, estimatedTokens:2370} };
    if (action === 'context-snapshot') {
      reads++;
      if (args.extension !== 'rpi-context' || Object.keys(args).length !== 1) errors.push('incorrect snapshot query');
      if (delay) await delay.promise;
      return { value: {sessionId: 'session-a', value: published} };
    }
    if (action === 'list-nodes') return { value: [{ id: 'rpi-work://local', name: 'Mac' }] };
    if (action === 'usage-entries') {
      usageCalls++;
      return { value: {
        nodeId: args.nodeId, entries, removed: [], nextCursor: `cursor-${usageCalls}`, hasMore: false,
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
      window.theme = theme => port1.postMessage({type:'theme', ...theme});
      window.notify = (field, value) => port1.postMessage({type:'hostState', field, value});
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
  await el('#sessions strong').filter({hasText:'检查日志'}).waitFor();
  assert.doesNotMatch(await el('#sessions').textContent(), /ff001122-1234/);
  await page.evaluate(() => window.notify('session', {id:'session-a',title:'检查日志',runStats:{running:true}}));
  await el('#runtime-summary.pending').waitFor();
  assert.equal(await el('#runtime-summary dl > div:visible').count(),1);
  await page.evaluate(() => window.notify('session', {id:'session-a',title:'检查日志',runStats:{running:true,ttftMs:620,outputTokens:0}}));
  await el('#runtime-ttft').waitFor();
  assert.equal(await el('#runtime-summary dl > div:visible').count(),3);
  assert.equal(await el('#runtime-output').textContent(),'0');
  const runtime = await el('#runtime-summary').boundingBox(), trend = await el('.overview').boundingBox();
  assert.ok(trend.y - runtime.y - runtime.height >= 10);
  assert.equal(await el('#mix li .hint').count(),3);
  assert.match(await el('#chart-detail').textContent(), /6 次请求/);
  await el('.bar').last().click();
  assert.match(await el('#chart-detail').textContent(), /缓存读取/);
  await el('[aria-controls="context-view"]').click();
  await el('#prompt-map').waitFor();
  assert.match(await el('#window-size').textContent(), /≈12K \/ 20K/);
  assert.equal(await el('#window-session').textContent(), '检查日志');
  assert.equal(await el('#window-cache').textContent(), '90%');
  assert.equal(await el('#cache-track i').evaluate(e => e.style.width), '90%');
  assert.notEqual(await el('#cache-track i').evaluate(e => getComputedStyle(e).backgroundColor), 'rgba(0, 0, 0, 0)');
  await el('#prompt-map > div').first().waitFor();
  const areas = await el('#prompt-map').evaluate(map => [...map.children].map(e => {
    const rect = e.getBoundingClientRect();
    return rect.width * rect.height / (map.clientWidth * map.clientHeight);
  }));
  assert.ok(Math.abs(areas.reduce((a,b) => a+b, 0)-1) < .002);
  assert.ok(Math.abs(areas[0]/areas[1] - 2100/3500) < .002);
  assert.ok(await el('body').evaluate(e => e.scrollWidth <= e.clientWidth));
  assert.match(await el('.context-session strong').first().textContent(), /检查日志/);
  assert.equal(await el('.context-session strong').last().getAttribute('title'), unnamed);
  assert.match(await el('.context-session strong').last().textContent(), /^会话 .*ff0011$/);
  await page.evaluate(() => window.notify('session', {id:'session-a',title:'排查启动时的历史同步',runStats:{running:true}}));
  await el('.context-session strong').filter({hasText:'排查启动时的历史同步'}).waitFor();
  assert.match(await el('#window-activity').textContent(), /进行中/);
  await page.evaluate(value => window.notify('context',value), {...context,tokens:25000,percent:125});
  await el('#window-note').filter({hasText:'已满'}).waitFor();
  assert.equal(await el('#window-track i').evaluate(e => e.style.width), '100%');
  assert.match(await el('#window-note').textContent(), /125%/);
  await page.evaluate(value => window.notify('context',value), context);
  assert.match(await el('#prompt-snapshot').textContent(), /TTFT 125 ms.*端到端 TPS 50/);
  assert.equal(await el('#prompt-map > div').count(), 10);
  assert.ok(await el('#tool-definitions').isHidden());
  await el('#estimates summary').click();
  await el('#tool-definitions').filter({hasText:'2,370 Token'}).waitFor();
  assert.match(await el('#prompt-snapshot').textContent(), /技能 1,320.*记忆 515.*项目指令 385.*工具说明 88/);
  assert.match(await el('#estimates').textContent(), /本次请求未上报工具结构/);
  await el('#estimates summary').click();
  assert.match(await el('#prompt-snapshot').textContent(), /文件读取 3,500/);
  assert.equal(await el('#live').getAttribute('aria-pressed'), 'false');
  if (process.env.CONTEXT_NARROW) await el('#session-context').screenshot({path:process.env.CONTEXT_NARROW});
  if (process.env.PANEL_PREVIEW) {
    await el('main').evaluate(el => el.scrollIntoView({block:'start'}));
    await page.screenshot({path:process.env.PANEL_PREVIEW});
  }
  const beforeHistory = usageCalls;
  published = null;
  await page.evaluate(() => window.notify('extensionHistory', {changed:true}));
  await el('#prompt-snapshot').filter({hasText:'分析上下文'}).waitFor();
  assert.equal(await el('#window-cache').textContent(), '—');
  assert.ok(await el('#cache-track').isHidden());
  published = snapshot;
  await page.evaluate(() => window.notify('extensionHistory', {changed:true}));
  await el('#prompt-map').waitFor();
  assert.equal(usageCalls, beforeHistory);
  await el('#live').click();
  await page.waitForTimeout(650);
  await el('#refresh:enabled').waitFor();
  const beforeLive = usageCalls;
  await page.evaluate(() => {
    for (let i = 0; i < 5; i++) window.notify('session', {id:'session-a', title:'排查启动时的历史同步', runStats:{running:false, outputTps:50}});
  });
  await page.waitForTimeout(700);
  await el('#refresh:enabled').waitFor();
  assert.equal(usageCalls, beforeLive + 1);
  await el('#live').click();
  assert.equal(await el('#live').getAttribute('aria-pressed'), 'false');
  const card = el('.context-card');
  assert.equal(await card.count(), 1);
  assert.equal(await card.locator('.context-grade').count(), 4);
  assert.deepEqual(await card.locator('.context-performance dd').allTextContents(), ['8', '—', '—']);
  assert.match(await card.locator('.context-session').first().locator('summary').textContent(), /RPM/);
  assert.equal(await card.locator('.context-session').count(), 2);
  assert.equal(await card.locator('.session-strip').count(), 2);
  assert.equal(await card.locator('.session-request-list li').count(), 0);
  assert.equal(await card.locator('.context-grades').evaluate(element =>
    getComputedStyle(element).gridTemplateColumns.split(' ').length), 1);
  await card.locator('.context-session').first().locator('summary').click();
  await card.locator('.context-session').first().locator('.session-request-list').waitFor();
  assert.equal(await card.locator('.session-request-list li').count(), 4);
  await el('#settings').click();
  await el('#back').click();
  assert.equal(await card.locator('.context-session[open]').count(), 1);
  await page.setViewportSize({ width: 980, height: 850 });
  assert.equal(await card.locator('.context-grades').evaluate(element =>
    getComputedStyle(element).gridTemplateColumns.split(' ').length), 2);
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth));
  if (process.env.CONTEXT_DARK) {
    await page.evaluate(() => window.theme({mode:'dark',values:{'--card':'#242529ff','--fg':'#f6f7faff','--muted':'#bcbdcaff','--line':'#42454aff'}}));
    await el('#session-context').screenshot({path:process.env.CONTEXT_DARK});
  }
  if (process.env.CONTEXT_PREVIEW) await el('#session-context').screenshot({path:process.env.CONTEXT_PREVIEW});
  // A notification for a different session and a no-op live read must leave
  // both the selected session's treemap and the expanded history untouched.
  await el('#live').click();
  await page.waitForTimeout(600);
  const beforeSame = usageCalls;
  const mapHandle = await el('#prompt-map').elementHandle();
  const listHandle = await el('.session-request-list').elementHandle();
  const status = await el('#status').elementHandle();
  await status.evaluate(e => {
    window.changes = [];
    const observer = new MutationObserver(() => window.changes.push(e.textContent));
    observer.observe(e, {subtree:true, childList:true, characterData:true});
  });
  await page.evaluate(() => {
    window.notify('extensionHistory', {changed:true});
    window.notify('session', {id:'session-a', title:'排查启动时的历史同步',runStats:{running:false,outputTps:50}});
  });
  await page.waitForTimeout(650);
  assert.equal(usageCalls,beforeSame);
  // A changed run with the same history is read silently.
  await page.evaluate(() => window.notify('session',{id:'session-a',title:'排查启动时的历史同步',runStats:{running:false,outputTps:51}}));
  await page.waitForTimeout(650);
  assert.equal(usageCalls,beforeSame + 1);
  assert.deepEqual(await status.evaluate(() => window.changes), []);
  assert.ok(await mapHandle.evaluate(e => e.isConnected));
  assert.ok(await listHandle.evaluate(e => e.isConnected && e.closest('details').open));
  published = {...snapshot, observedAt:now+1, estimatedTokens:{...snapshot.estimatedTokens,system:2200,skills:0}};
  await page.evaluate(() => window.notify('extensionHistory',{changed:true}));
  await el('#prompt-snapshot').filter({hasText:'系统提示词 2,200'}).waitFor();
  assert.ok(await mapHandle.evaluate(e => e.isConnected));
  assert.equal(await el('#prompt-map > div').count(), 9);
  assert.doesNotMatch(await el('#prompt-snapshot').textContent(),/技能 1,320/);
  // New usage must update the open details without collapsing it.
  entries.push(entry('a5','session-a',1,12000));
  await page.evaluate(() => window.notify('session',{id:'session-a',title:'排查启动时的历史同步',runStats:{running:false}}));
  await el('.session-request-list li').nth(4).waitFor();
  assert.equal(await card.locator('.context-session[open]').count(),1);
  await el('#live').click();
  const beforeRead = reads;
  delay = Promise.withResolvers();
  await el('#refresh').click();
  await el('#refresh:enabled').waitFor();
  assert.equal(reads, beforeRead + 1);
  await page.evaluate(() => window.notify('context', {sessionId:'remote', local:false}));
  await el('#prompt-map').waitFor({state:'detached'});
  const stopped = usageCalls;
  delay.resolve();
  await page.evaluate(() => window.notify('session',{runStats:{running:false}}));
  await page.waitForTimeout(550);
  assert.equal(usageCalls, stopped);
  assert.equal(await el('#prompt-snapshot').textContent(), '');
  await page.evaluate(() => window.notify('context', null));
  await el('#session-context').waitFor({state:'hidden'});
  assert.ok(await el('#context-empty').isVisible());
  assert.ok(await el('#collection').isHidden());
  await el('#settings').click();
  assert.ok(await el('main').isHidden());
  assert.ok(await el('#collection').isVisible());
  assert.equal(await el('#back').evaluate(e => e === document.activeElement), true);
  await el('#collect-context').check();
  await el('#collect-context').press('Escape');
  assert.ok(await el('#context-view').isVisible());
  assert.equal(await el('#settings').evaluate(e => e === document.activeElement), true);
  assert.equal(usageCalls, stopped);
  await el('#settings').click();
  assert.equal(await el('#collect-context').isChecked(), false);
  assert.equal(await el('#collect-history').isChecked(), false);
  await el('#collect-history').check();
  await el('#save-collection').click();
  await el('#collection-note').filter({hasText:'已保存'}).waitFor();
  await el('#back').click();
  assert.ok(await el('#context-view').isVisible());
  assert.ok(await el('#collection').isHidden());
  assert.equal(await el('#index-choice, #native-choice, [aria-label="数据来源"]').count(),0);
  await el('#refresh:enabled').waitFor();
  assert.deepEqual(collection, {history:true,context:false});
  assert.equal(indexCalls.length, 2);
  assert.equal(await el('.context-session strong').textContent(), '排查启动时的历史同步');
  assert.equal(indexCalls[0].endMs-indexCalls[0].startMs,3600000);
  assert.equal(indexCalls[1].cursor.revision,2);
  assert.equal(usageCalls, stopped);
  assert.deepEqual(await card.locator('.context-performance dd').allTextContents(), ['120','50','75 ms']);
  await el('.context-session summary').click();
  await el('.session-request-list').waitFor();
  await el('#live').click();
  await page.evaluate(() => window.notify('extensionHistory',{changed:true}));
  await page.waitForTimeout(650);
  await el('#refresh:enabled').waitFor();
  assert.equal(indexCalls.at(-1).after,2);
  assert.equal(usageCalls, stopped);
  assert.match(await card.locator('header').textContent(), /3 个请求/);
  assert.equal(await card.locator('.session-request-list li').count(), 3);
  const indexedCard = await card.elementHandle();
  const beforeRepeat = indexCalls.length;
  await page.evaluate(() => window.notify('extensionHistory',{changed:true}));
  await page.waitForTimeout(650);
  assert.equal(indexCalls.length,beforeRepeat+1);
  assert.ok(await indexedCard.evaluate(el => el.isConnected));
  await el('#live').click();
  // A window without captured records automatically uses the node's history.
  emptyIndex = true;
  await el('[data-range="5h"]').click();
  await el('#refresh:enabled').waitFor();
  assert.equal(usageCalls, stopped+1);
  assert.match(await card.locator('header').textContent(), /7 个请求/);
  emptyIndex = false;
  await el('[data-range="1h"]').click();
  await el('#refresh:enabled').waitFor();
  assert.equal(usageCalls, stopped+1);
  assert.match(await card.locator('header').textContent(), /2 个请求/);
  assert.deepEqual(errors, []);
  console.log('PASS: event refresh, snapshot isolation, responsive score grid, session composition bars and request list');
}

(async () => {
  const engine = process.argv[2] || 'chromium';
  const browser = await playwright[engine].launch({ executablePath: process.env.PLAYWRIGHT_EXECUTABLE_PATH });
  try { await test(browser); } finally { await browser.close(); }
})().catch(error => { console.error(error); process.exitCode = 1; });
