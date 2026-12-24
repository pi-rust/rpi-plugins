// Two actual inspector frames sharing a temporary in-memory plugin store.
const fs = require('node:fs'),
  path = require('node:path'),
  assert = require('node:assert/strict');
const bridge = fs.readFileSync(process.argv[2], 'utf8');
const panel = (name) => fs.readFileSync(path.join(process.argv[3], 'panels', name), 'utf8');
assert.deepEqual(JSON.parse(panel('component.json')).actions['member-chat'], {
  capability: 'desktop.observeChat',
  localOnly: true,
});
const a = 'a'.repeat(32),
  b = 'b'.repeat(32),
  p = JSON.stringify(['bots.v1', 'local', 'demo']);
const key = p.replace('bots.v1', 'mail.v1'),
  queue = 'flow.goals.v1:',
  source = a + ':read',
  dest = b + ':none';
const people = [
  { key: a, name: '实施', tools: 'read', memory: '个人记忆' },
  { key: b, name: '质量保障', tools: 'none' },
];
const data = {
  [p]: people,
  [queue + source]: { project: p, items: [{ id: '1'.repeat(32), text: '联调订单服务', batch: 'order' }] },
};
const batch = {
  id: 'order',
  goal: '联调订单服务',
  base: 'abc',
  workers: [
    {
      role: '接口开发',
      state: 'question',
      attempt: 2,
      session: 'private-worker-id',
      activity: [],
      deps: [],
      task: '校验接口',
      text: '退款条目按哪种格式传递？',
    },
  ],
};
function setup({ html, data, batch, source }) {
  Object.assign(window, {
    data,
    batch,
    source,
    logs: [],
    counter: 0,
    assistant: { role: 'assistant', id: 'last', text: '使用 JSON，核对时区。' },
    session: { id: 'session-1', title: '订单项目', activity: 'inactive', projectId: 'demo' },
    workspace: { local: true, connected: true, project: { id: 'demo', name: '订单服务' } },
  });
  window.webkit = {
    messageHandlers: {
      workInspectorPanel: {
        postMessage(raw) {
          if (raw === 'ready') return;
          const { action, id, arguments: args } = JSON.parse(raw);
          logs.push({ action, args });
          let value, error;
          switch (action) {
            case 'bots-get':
              value = { found: args.key in window.data, value: window.data[args.key] };
              break;
            case 'bots-set':
              window.data[args.key] = args.value;
              value = { stored: true };
              break;
            case 'workspace':
              value = { value: workspace };
              break;
            case 'session':
              value = { value: session };
              break;
            case 'member-chat':
              value = { value: { messages: [{ role: 'user', text: '不公开的对话' }, assistant] } };
              break;
            case 'member-create':
            case 'member-open':
              value = { handle: 'member-' + ++counter };
              break;
            case 'member-resources':
              value = { readiness: 'verified', executable: true, truncated: false, tools: [] };
              break;
            case 'member-access':
              value = {
                protocol: 1,
                session: { send: true, stop: true },
                actions: {
                  'member-send': { capability: 'desktop.sessions.send', localOnly: true },
                  'member-stop': { capability: 'desktop.sessions.stop', localOnly: true },
                },
              };
              break;
            case 'member-observe':
              value = { runId: null, cursor: 1, activity: 'inactive' };
              break;
            case 'member-subscribe':
              value = { subscription: 'listener-' + ++counter, cursor: 1 };
              break;
            case 'member-unsubscribe':
              value = { removed: true };
              break;
            case 'bot-open':
              value = { opened: true };
              break;
            case 'watch-notify':
              value = { shown: true };
              break;
            case 'flow-state':
              value = args.models
                ? { models: [] }
                : args.source
                  ? args.source === source
                    ? batch
                    : window.reports
                  : { value: batch, subscribed: true };
              break;
            case 'flow-control':
              if (window.lose) error = '回执未知';
              else value = { submitted: true };
              break;
            case 'trace':
              value = { messages: [] };
              break;
            default:
              throw Error(action);
          }
          workInspectorPanelReply(JSON.stringify({ id, value, error }));
        },
      },
    },
  };
  workInspectorPanelMount(html);
}
(async () => {
  const browser = await require('playwright').chromium.launch();
  const errors = [];
  let page;
  const frame = () => page.frameLocator('iframe'),
    $ = (id) => frame().locator('#' + id),
    idle = () => frame().locator('#mail[aria-busy=false]').waitFor(),
    click = async (id) => {
      await $(id).click();
      await idle();
    },
    press = async (text) => {
      await frame().getByRole('button', { name: text, exact: true }).click();
      await idle();
    },
    count = (action) => page.evaluate((action) => logs.filter((x) => x.action === action).length, action),
    result = (re) => $('result').filter({ hasText: re }).waitFor(),
    shot = async (name) => {
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') });
    };
  async function mount(view = 'inbox', store = data) {
    if (page) await page.close();
    page = await browser.newPage({ viewport: { width: 385, height: 940 }, deviceScaleFactor: 2 });
    page.setDefaultTimeout(4000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.setContent(
      '<style>body{margin:0}iframe{border:0;width:100%;height:100vh}</style><body></body>',
    );
    await page.addScriptTag({ content: bridge });
    await page.evaluate(setup, { html: panel(view + '.html'), data: store, batch, source });
    if (view === 'inbox') {
      await idle();
      await $('relay').locator('summary').click();
    }
  }
  try {
    await mount();
    assert.equal(await count('member-chat'), 0);
    assert.equal(await count('flow-state'), 0);
    await click('trackTeam');
    await $('questions').filter({ hasText: '退款条目' }).waitFor();
    await click('trackTeam');
    await click('scanTeam');
    await $('relayInfo').filter({ hasText: '1 个任务' }).waitFor();
    await shot('relay-ask');
    await page.setViewportSize({ width: 280, height: 920 });
    assert.ok(
      await frame()
        .locator('body')
        .evaluate((x) => x.scrollWidth <= innerWidth),
    );
    await press('核对并求助');
    assert.equal(await $('kind').inputValue(), 'help');
    assert.ok(await $('sender').isDisabled());
    assert.equal(await $('request').inputValue(), batch.workers[0].text);
    await $('addresses').locator('input').check();
    await page.evaluate(() => batch.workers[0].attempt++);
    await click('submitMail');
    await result(/原提问已变化/);
    assert.equal(await count('bots-set'), 0);
    await page.evaluate(() => batch.workers[0].attempt--);
    await click('submitMail');
    assert.equal(await count('member-send'), 0);
    assert.equal(await count('flow-control'), 0);
    await click('scanTeam');
    await $('questions').filter({ hasText: '查看求助记录' }).waitFor();
    const sent = await page.evaluate(() => data);
    assert.doesNotMatch(JSON.stringify(sent[key]), /private-worker-id|个人记忆/);
    await $('mailBot').selectOption(b);
    await frame().locator('[data-box=in]').click();
    await press('带到成员会话');
    assert.equal(await $('memberDraft').inputValue(), batch.workers[0].text);
    await click('memberOpen');
    await press('答复');
    await press('带入当前助手回复');
    assert.equal(await frame().locator('[aria-label="答复内容"]').inputValue(), '使用 JSON，核对时区。');
    await page.evaluate(() => (assistant.id = 'changed'));
    await press('提交答复');
    await result(/助手回复已变化/);
    await page.evaluate(() => (assistant.id = 'last'));
    await press('提交答复');
    await $('mailBot').selectOption(a);
    await frame().locator('[data-box=out]').click();
    await page.evaluate(() => (batch.workers[0].pending = true));
    await press('带回提问任务');
    await result(/原提问已变化/);
    assert.equal(await count('bot-open'), 0);
    await page.evaluate(() => (batch.workers[0].pending = false));
    await press('带回提问任务');
    await result(/两分钟/);
    const store = await page.evaluate(() => data);
    const hint = store['flow.focus.v1'];
    assert.doesNotMatch(JSON.stringify(hint), /private-worker-id|JSON|退款/);
    assert.equal(hint.attempt, 2);
    assert.equal(await count('flow-control'), 0);
    await mount('flow', store);
    await $('instruction').waitFor();
    assert.match(await $('instruction').inputValue(), /使用 JSON/);
    assert.equal(await count('flow-control'), 0);
    await shot('relay-return');
    await page.evaluate((k) => (data[k].items[0].to[0].done = Date.now()), key);
    await $('sendWorker').click();
    await $('notice').filter({ hasText: '定位已变化' }).waitFor();
    assert.equal(await count('flow-control'), 0);
    await page.evaluate((k) => {
      delete data[k].items[0].to[0].done;
      window.lose = true;
    }, key);
    await $('sendWorker').click();
    await $('notice').filter({ hasText: '回执未知' }).waitFor();
    await $('sendWorker').click();
    await $('notice').filter({ hasText: '定位已变化' }).waitFor();
    assert.equal(await count('flow-control'), 1);
    await mount('flow', store);
    await $('instruction').waitFor();
    await $('instruction').fill('请按 JSON 实现');
    await $('sendWorker').click();
    await $('notice').filter({ hasText: '请求已提交' }).waitFor();
    assert.deepEqual(await page.evaluate(() => logs.find((x) => x.action === 'flow-control').args), {
      operation: 'continue',
      id: 'order',
      index: 0,
      attempt: 2,
      text: '请按 JSON 实现',
    });
    await mount('inbox', sent);
    await $('mailBot').selectOption(b);
    await press('加入我的队列');
    const withQueue = await page.evaluate(() => data);
    withQueue[queue + dest].items[0].batch = 'review';
    await mount('inbox', withQueue);
    await $('mailBot').selectOption(b);
    await page.evaluate(
      () =>
        (window.reports = {
          id: 'review',
          workers: [
            { state: 'done', role: '测试', attempt: 1, text: '不公开的其他回复', deliveryReport: '公开报告' },
          ],
        }),
    );
    await press('答复');
    await press('选择公开报告');
    await press('Worker #1 · 测试 · 第 1 次 · review');
    await page.evaluate(() => reports.workers[0].attempt++);
    await press('提交答复');
    await result(/报告已变化/);
    await mount();
    await click('chatHelp');
    await result(/先关联/);
    assert.equal(await count('member-chat'), 0);
    await $('memberSessions').locator('summary').first().click();
    await click('memberOpen');
    await $('mailBot').selectOption(b);
    await click('memberCreate');
    await click('teamListen');
    await result(/2\/2/);
    await click('teamPause');
    assert.equal(await count('member-unsubscribe'), 2);
    await $('mailBot').selectOption(a);
    await click('chatHelp');
    await $('addresses').locator('input').check();
    await click('submitMail');
    await $('mailBot').selectOption(b);
    await frame().locator('[data-box=in]').click();
    await press('答复');
    await frame().locator('[aria-label="答复内容"]').fill('已复核');
    await press('提交答复');
    await $('mailBot').selectOption(a);
    await frame().locator('[data-box=out]').click();
    await press('带回来源成员');
    assert.match(await $('memberDraft').inputValue(), /已复核/);
    assert.equal(await count('member-send'), 0);
    assert.doesNotMatch(
      JSON.stringify(await page.evaluate((k) => data[k], key)),
      /个人记忆|不公开的对话|member-1/,
    );
    assert.deepEqual(errors, []);
    console.log(
      'Team relay passed: questions, approvals, replies, reports, return, lost receipts, session isolation',
    );
  } catch (e) {
    console.error(
      errors,
      await page.evaluate(() => logs.slice(-12)),
      await frame()
        .locator('body')
        .innerText({ timeout: 1000 })
        .catch(() => ''),
    );
    throw e;
  } finally {
    await browser.close();
  }
})();
