const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const root = process.argv[3],
  read = (name) => fs.readFileSync(path.join(root, name), 'utf8'),
  bridge = fs.readFileSync(process.argv[2], 'utf8');
const component = JSON.parse(read('panels/component.json')),
  manifest = JSON.parse(read('plugin.json'));
const html = {};
for (const [id, scope] of [
  ['knowledge', 'project'],
  ['extract', 'session'],
  ['bots', 'project'],
]) {
  assert.equal(manifest.contributions.find((x) => x.id === id).scope, scope);
  html[id] = read('panels/' + component.panels.find((x) => x.id === id).entry);
  assert.ok(Buffer.byteLength(html[id]) <= 65536);
}
const a = 'a'.repeat(32),
  t = 'b'.repeat(32),
  source = a + '_' + t + ':read',
  project = JSON.stringify(['bots.v1', 'local', 'one']),
  key = project.replace('bots.v1', 'facts.v1'),
  q = 'flow.goals.v1:' + source;
const values = {
  [project]: [
    {
      key: a,
      name: '测试设计',
      purpose: '验证订单边界',
      tools: 'read',
      model: { provider: 'fixture', id: 'review' },
      memory: '仅个人记忆',
      chats: [{ id: t, title: '订单发布' }],
    },
  ],
  [q]: {
    project,
    items: [
      { id: '1'.repeat(32), text: '核对订单金额' },
      { id: '2'.repeat(32), text: '旧任务', batch: 'old' },
    ],
  },
};
const reports = {
  id: 'source-1',
  workers: [
    {
      state: 'done',
      role: '分析',
      attempt: 1,
      text: 'private peer text',
      deliveryReport: '金额采用整数分。只在展示时换算为元。',
    },
    { state: 'failed', role: '错误', text: 'never expose' },
  ],
};
const [search, zoom] = process.env.OPTCHAT_FIXTURE
  ? JSON.parse(fs.readFileSync(process.env.OPTCHAT_FIXTURE, 'utf8'))
  : [
      '1 message contains "invoice-fixture", newest first:\n0 · 2026-12-15 · user: invoice-fixture 订单金额以分为单位。',
      '0 · 2026-12-15 · user\ninvoice-fixture 订单金额以分为单位。\n[characters 0-26 of 26]',
    ];
const messages = [
  { role: 'toolResult', name: 'search', text: search },
  { role: 'toolResult', name: 'functions.zoom', text: zoom },
  ...['echo', 'tool', 'other'].map((x) => ({
    role: 'toolResult',
    name: 'zoom',
    text: `1 · 2026-12-15 · ${x}\nprivate`,
  })),
  { role: 'toolResult', name: 'zoom', isError: true, text: zoom },
  { role: 'assistant', text: 'never expose' },
  { role: 'toolResult', name: 'other', text: zoom },
];
const setup = ({ markup, values, reports, messages, project, key }) => {
  Object.assign(window, {
    values,
    reports,
    messages,
    calls: [],
    workspace: { nodeId: 'local', local: true, connected: true, project: { id: 'one', name: '结算服务' } },
    session: { id: 'fixture-session', projectId: 'one' },
    advice: { facts: ['金额使用整数分，展示时换算为元。'] },
  });
  window.change = (id, local = true) => {
    workspace = { ...workspace, local, project: { id, name: id } };
    session = { id: 'new', projectId: id };
    workInspectorPanelEvent(JSON.stringify({ type: 'hostState', field: 'workspace', value: workspace }));
  };
  window.webkit = {
    messageHandlers: {
      workInspectorPanel: {
        postMessage(raw) {
          if (raw === 'ready') return;
          const { id, action, arguments: args } = JSON.parse(raw);
          calls.push({ action, args });
          let value, error;
          if (action === 'workspace') value = { value: workspace };
          else if (action === 'session') value = { value: session };
          else if (action === 'trace')
            value = args.cursor
              ? { messages: [] }
              : { messages, nextCursor: { beforeId: 'id', leafId: 'leaf' } };
          else if (action === 'bots-get') value = { found: args.key in values, value: values[args.key] };
          else if (action === 'bots-set') {
            values[args.key] = args.value;
            value = { stored: true };
          } else if (action === 'entries') value = { count: args.items.length };
          else if (action === 'bot-open') {
            if (window.expire) values[key].items.forEach((f) => (f.state = 'expired'));
            value = { opened: true };
          } else if (action === 'flow-start') value = { id: 'new-run' };
          else if (action === 'flow-state') value = args.source ? (args.history ? [] : null) : reports;
          else if (action === 'draft') value = { inserted: true };
          else if (action === 'models') value = { models: [{ provider: 'fixture', id: 'review' }] };
          else if (action === 'plan') value = { text: JSON.stringify(window.advice) };
          else throw Error('Unexpected action ' + action);
          if (window.hold === action) {
            window.release = () => workInspectorPanelReply(JSON.stringify({ id, value }));
            return;
          }
          workInspectorPanelReply(JSON.stringify({ id, value, error }));
        },
      },
    },
  };
  workInspectorPanelMount(markup);
};
(async () => {
  const browser = await require('playwright').chromium.launch(),
    errors = [];
  let page;
  try {
    const $ = (q) => page.frameLocator('iframe').locator(q),
      click = (q) => $(q).click(),
      idle = () => $('#page[aria-busy=false]').waitFor();
    async function mount(name) {
      const v = page ? await page.evaluate(() => values) : values;
      if (page) await page.close();
      page = await browser.newPage({
        viewport: { width: 390, height: 865 },
        deviceScaleFactor: 2,
        timezoneId: 'Asia/Shanghai',
      });
      page.setDefaultTimeout(4400);
      page.on('pageerror', (e) => errors.push(e.message));
      await page.setContent(
        '<style>body{margin:0}iframe{width:100%;height:100vh;border:none}</style><body></body>',
      );
      await page.addScriptTag({ content: bridge });
      await page.evaluate(setup, { markup: html[name], values: v, reports, messages, project, key });
      if (name !== 'bots') await idle();
    }
    const book = () => page.evaluate((k) => values[k].items, key),
      items = () => page.evaluate((k) => values[k].items, q),
      count = (name) => page.evaluate((n) => calls.filter((c) => c.action === n).length, name);
    const notice = (p) => $('#result').filter({ hasText: p }).waitFor();
    const shot = async (n) => {
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
    };
    const tab = (id) => click(`[data-view=${id}]`);
    const card = (text) => $('#entries article').filter({ hasText: text });
    const target = async () => {
      await click('#targetBox summary');
      await $('#target').selectOption(source);
      await idle();
      await $('#goal option').first().waitFor({ state: 'attached' });
    };
    await mount('extract');
    assert.equal(await count('trace'), 0);
    assert.equal(await count('flow-state'), 0);
    await click('#readOpt');
    await idle();
    assert.equal(await $('#choices button').count(), 2);
    assert.doesNotMatch(await $('#choices').textContent(), /private|never expose/);
    await $('#choices button').first().click();
    assert.match(await $('#body').inputValue(), /invoice-fixture/);
    await $('#body').fill('订单金额以分为单位。');
    await $('#tags').fill('订单，金额');
    await require('./theme.cjs')(page, $, () => shot('knowledge-extract'));
    assert.equal(await $('#body').inputValue(), '订单金额以分为单位。');
    await click('#submit');
    await notice(/已提交/);
    assert.equal((await book())[0].state, 'pending');
    assert.match((await book())[0].origin, /OptChat zoom #0/);
    assert.doesNotMatch(JSON.stringify(await book()), /invoice-fixture|private|never expose/);
    await click('#readOpt');
    await idle();
    await click('#older');
    await idle();
    assert.equal(await $('#choices button').count(), 0);
    await click('#reports');
    await idle();
    assert.equal(await $('#choices button').count(), 1);
    await $('#choices button').click();
    assert.equal(await $('#body').inputValue(), reports.workers[0].deliveryReport);
    await page.evaluate(() => reports.workers[0].attempt++);
    await click('#submit');
    await notice(/交付已变化/);
    assert.equal((await book()).length, 1);
    await click('#discard');
    await click('#reports');
    await idle();
    await $('#choices button').click();
    await click('#submit');
    await notice(/已提交/);
    assert.equal((await book()).length, 2);
    await click('#page details summary');
    await $('#lookup').fill('订单');
    await click('#search');
    await notice(/未发送/);
    assert.match(
      await page.evaluate(() => calls.find((c) => c.action === 'draft').args.text),
      /OptChat search\("订单"\)/,
    );
    await mount('knowledge');
    assert.equal(await $('#entries article').count(), 0);
    assert.equal(await count('trace'), 0);
    await tab('pending');
    await card('OptChat').getByText('审核条目').click();
    await click('#publish');
    await notice(/已保存/);
    assert.equal(await $('#entries article').count(), 1);
    await tab('pending');
    await card('Worker').getByText('审核条目').click();
    await click('#ai summary');
    await click('#models');
    await idle();
    await $('#model').selectOption({ index: 1 });
    await click('#generate');
    await idle();
    const args = await page.evaluate(() => calls.find((x) => x.action === 'plan').args);
    assert.deepEqual(Object.keys(args).sort(), ['model', 'prompt']);
    assert.match(args.prompt, /只在展示时/);
    assert.doesNotMatch(args.prompt, /fixture-session|仅个人记忆|private peer/);
    assert.equal((await book()).filter((x) => x.state === 'active').length, 1);
    await $('#suggestions button').click();
    await $('#tags').fill('展示');
    await click('#publish');
    await notice(/已保存/);
    await click('#create');
    await $('#body').fill('退款需要记录原支付渠道。');
    await $('#tags').fill('退款');
    await click('#publish');
    await notice(/已保存/);
    await target();
    assert.equal(await $('#goal option').count(), 1);
    assert.match(await $('#entries article').first().innerText(), /订单金额/);
    await $('#entries input').first().check();
    await shot('knowledge-pick');
    await click('#attach');
    await notice(/已保存选取/);
    const chosen = (await items())[0];
    assert.equal(chosen.refs.length, 1);
    assert.doesNotMatch(JSON.stringify(chosen), /以分为单位/);
    await card('订单金额').getByText('标为失效').click();
    await notice(/已失效/);
    async function stage() {
      await mount('bots');
      await $('#job').waitFor();
      await $('#topic').selectOption(t);
      await $('#queue').evaluate((el) => (el.open = true));
      await $('#goalRows').getByText('载入分工').click();
    }
    await stage();
    await click('#delegate');
    await $('#notice')
      .filter({ hasText: /知识已变/ })
      .waitFor();
    assert.equal(await count('bot-open'), 0);
    assert.equal(await count('flow-start'), 0);
    await mount('knowledge');
    await tab('expired');
    await card('订单金额').locator('summary').click();
    await card('订单金额').getByText('载入上一版').click();
    await click('#publish');
    await notice(/已保存/);
    assert.notEqual((await book())[0].rev, chosen.refs[0]);
    await target();
    assert.ok(await $('#attach').isDisabled());
    await click('#clear');
    await card('订单金额').locator('input').check();
    await click('#attach');
    await notice(/已保存选取/);
    const original = await page.evaluate(
      ({ q, project }) => [values[q].items[0].text, values[project][0].memory],
      { q, project },
    );
    await page.evaluate(
      ({ q, project }) => {
        values[q].items[0].text = 'a'.repeat(900);
        values[project][0].memory = 'b'.repeat(1200);
      },
      { q, project },
    );
    await stage();
    await click('#delegate');
    await $('#notice').filter({ hasText: /2400/ }).waitFor();
    assert.equal(await count('flow-start'), 0);
    await page.evaluate(
      ({ q, project, original }) => {
        [values[q].items[0].text, values[project][0].memory] = original;
      },
      { q, project, original },
    );
    await stage();
    await page.evaluate(() => (window.expire = true));
    await click('#delegate');
    await $('#notice')
      .filter({ hasText: /知识已变/ })
      .waitFor();
    assert.equal(await count('flow-start'), 0);
    assert.ok(!(await items())[0].ticket);
    await page.evaluate((k) => values[k].items.forEach((f) => (f.state = 'active')), key);
    await stage();
    await click('#delegate');
    await page.waitForFunction(() => calls.some((x) => x.action === 'flow-start'));
    const run = await page.evaluate(() => calls.find((x) => x.action === 'flow-start').args);
    assert.match(run.goal, /订单金额以分为单位/);
    assert.doesNotMatch(run.goal, /退款需要|展示时|OptChat|fixture-session/);
    assert.ok(Buffer.byteLength(JSON.stringify(run)) <= 2400);
    await mount('knowledge');
    for (const n of [1, 2]) {
      await click('#create');
      await $('#body').fill('内容' + n + '界'.repeat(105));
      await click('#publish');
      await notice(/已保存/);
    }
    await page.evaluate((k) => values[k].items.push({ id: '3'.repeat(32), text: '验证内容' }), q);
    await target();
    await card('内容1').locator('input').check();
    await card('内容2').locator('input').check();
    assert.ok(await $('#attach').isDisabled());
    await click('#clear');
    for (let i = 0; i < 4; i++) await $('#entries input').nth(i).check();
    assert.ok(await $('#attach').isDisabled());
    await click('#clear');
    await card('内容1').locator('input').check();
    await page.evaluate((k) => (values[k].items.at(-1).text = '已更新'), q);
    await click('#attach');
    await notice(/其他窗口/);
    assert.ok(!(await items()).at(-1).refs);
    await click('#create');
    await $('#body').fill('应保留的输入');
    await click('#ai summary');
    await click('#models');
    await idle();
    await $('#model').selectOption({ index: 1 });
    await page.evaluate(() => (window.advice = { facts: ['fake'], tools: 'edit' }));
    await click('#generate');
    await notice(/格式错误/);
    assert.equal(await $('#body').inputValue(), '应保留的输入');
    await page.evaluate(() => (window.hold = 'plan'));
    await click('#generate');
    await page.waitForFunction(() => !!window.release);
    await page.evaluate(() => {
      change('other');
      release();
    });
    await idle();
    assert.equal(await $('#body').inputValue(), '');
    assert.equal(await $('#entries article').count(), 0);
    await page.setViewportSize({ width: 310, height: 720 });
    assert.ok(await $('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
    await mount('extract');
    await click('#readOpt');
    await idle();
    await $('#choices button').first().click();
    await page.evaluate(() =>
      workInspectorPanelEvent(
        JSON.stringify({ type: 'hostState', field: 'session', value: { id: 'other', projectId: 'one' } }),
      ),
    );
    await notice(/会话已切换/);
    assert.equal(await $('#body').inputValue(), '');
    await mount('extract');
    await page.evaluate(() => (window.hold = 'trace'));
    await click('#readOpt');
    await page.waitForFunction(() => !!window.release);
    await page.evaluate(() => {
      change('other');
      release();
    });
    await idle();
    assert.equal(await $('#choices button').count(), 0);
    assert.equal(await $('#body').inputValue(), '');
    await page.evaluate(() => change('remote', false));
    await notice(/本机项目/);
    assert.ok(await $('#page').isHidden());
    assert.deepEqual(errors, []);
    console.log(
      'OptChat excerpts, report freshness, review, AI isolation, recommendation, expiry, restoration and dispatch passed',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
