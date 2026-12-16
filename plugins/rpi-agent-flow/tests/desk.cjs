// Exercise the packaged dashboard using the host's real sandbox bootstrap.
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const root = process.argv[3],
  read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const manifest = JSON.parse(read('plugin.json')),
  component = JSON.parse(read('panels/component.json'));
const bridge = fs.readFileSync(process.argv[2], 'utf8'),
  html = read('panels/desk.html');
for (const name of ['bots', 'watch', 'desk']) {
  assert.equal(manifest.contributions.find((i) => i.id === name)?.scope, 'project');
  assert.equal(manifest.contributions.find((i) => i.id === name + '-open')?.action.target, name);
  assert.equal(component.panels.find((i) => i.id === name)?.entry, name + '.html');
}
assert.ok(Buffer.byteLength(html) < 65536);
const a = 'a'.repeat(32),
  b = 'b'.repeat(32),
  t = 'c'.repeat(32),
  project = JSON.stringify(['bots.v1', 'local', 'one']),
  rules = project.replace('bots.v1', 'scan.v1');
const topic = a + '_' + t + ':read',
  queue = 'flow.goals.v1:' + topic;
const profiles = [
  {
    key: a,
    name: '代码审查',
    purpose: '审查项目改动',
    tools: 'read',
    model: { id: 'reviewer', provider: 'fixture' },
    chats: [{ id: t, title: '结算流程' }],
    memory: '订单金额以分为单位。',
    notes: '报告附文件位置。',
    teams: [
      {
        id: 'e'.repeat(32),
        name: '发布检查组',
        members: [a, b],
        room: '12345678-1234-1234-1234-123456789abc',
      },
    ],
  },
  {
    key: b,
    name: '测试设计',
    purpose: '覆盖正常流程和边界条件',
    tools: 'none',
    chats: [{ id: t, title: '发布验证' }],
  },
];
const values = {
  [project]: profiles,
  [rules]: [
    {
      id: '7'.repeat(32),
      bot: b,
      topic: '',
      tools: 'none',
      event: 'dirty',
      goal: '检查未提交变更',
      schedule: { type: 'every', seconds: 60 },
      enabled: true,
      next: 1000,
    },
  ],
  [queue]: {
    project,
    items: [
      { id: '1'.repeat(32), text: '复核接口退款边界' },
      { id: '2'.repeat(32), text: '核对订单折扣', batch: 'run' },
    ],
  },
  ['flow.goals.v1:' + b + ':none']: {
    project,
    items: [{ id: '3'.repeat(32), text: '核对测试覆盖范围', ticket: '4'.repeat(32) }],
  },
};
const live = {
  id: 'run',
  goal: '核对订单折扣',
  workers: [
    {
      role: '审查员',
      state: 'approval',
      session: 'secret-session',
      attempt: 1,
      text: '等待读取 checkout.py',
    },
    { role: '测试员', state: 'running', session: 'two', attempt: 1 },
    { role: '文档', state: 'done', attempt: 1 },
  ],
  coordinator: { remaining: 2, revision: 2, busy: false, advice: { summary: '尚缺边界用例' } },
};
(async () => {
  const browser = await require('playwright').chromium.launch();
  const errors = [];
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 780 },
      deviceScaleFactor: 2,
      timezoneId: 'Asia/Shanghai',
    });
    page.setDefaultTimeout(5000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.install({ time: new Date('2027-01-04T01:00:00Z') });
    await page.setContent(
      '<style>body{margin:0}iframe{width:100%;height:100vh;border:none}</style><body></body>',
    );
    await page.addScriptTag({ content: bridge });
    await page.evaluate(
      ({ html, values, live, topic, a, b, project }) => {
        Object.assign(window, {
          values,
          live,
          workspace: {
            connected: true,
            local: true,
            nodeId: 'local',
            project: { id: 'one', name: '订单服务' },
          },
          calls: [],
          linked: [],
          active: 0,
          peak: 0,
        });
        window.switchProject = (id, local = true) => {
          workspace = { ...workspace, local, project: { id, name: '项目 ' + id } };
          workInspectorPanelEvent(
            JSON.stringify({ type: 'hostState', field: 'workspace', value: workspace }),
          );
        };
        window.webkit = {
          messageHandlers: {
            workInspectorPanel: {
              postMessage(raw) {
                if (raw === 'ready') return;
                const { action, id, arguments: args } = JSON.parse(raw);
                calls.push({ action, args });
                let value, error;
                if (action === 'workspace') value = { value: workspace };
                else if (action === 'bots-get')
                  value = { found: args.key in values, value: values[args.key] };
                else if (action === 'bots-set') {
                  if (window.rejectQueue && args.key.startsWith('flow.goals.v1:')) {
                    window.rejectQueue = false;
                    error = '模拟存储不可用';
                  } else values[args.key] = args.value;
                  value = { stored: true };
                  if (window.loseQueue && args.key.startsWith('flow.goals.v1:')) {
                    window.loseQueue = false;
                    error = '模拟丢失回执';
                  }
                } else if (action === 'models') value = { models: [{ provider: 'fixture', id: 'builder' }] };
                else if (action === 'plan') {
                  value = { text: JSON.stringify(window.advice) };
                  if (window.deferPlan) {
                    window.finishPlan = () => workInspectorPanelReply(JSON.stringify({ id, value }));
                    return;
                  }
                } else if (action === 'flow-state') {
                  const source = args.source;
                  if (window.orgFixture) value=(args.history?orgFixture.history[source]||[]:orgFixture.live[source]||null);
                  else if (source === topic) value = live;
                  else if (source === b + ':none') error = '读批次失败';
                  else if (source === a + ':read' && !linked.includes(source)) error = '请先打开专属对话。';
                  else value = null;
                  if (window.hold && source === (window.orgFixture ? topic.replace(':read', ':edit') : topic)) {
                    window.finish = () => workInspectorPanelReply(JSON.stringify({ id, value }));
                    return;
                  }
                } else if (action === 'bot-open') {
                  linked.push(args.key + ':' + args.tools);
                  value = { opened: true };
                } else if (action === 'flow-open') value = { opened: true };
                else if (action === 'watch-git') value = { isRepository: true, files: [], branch: 'main' };
                else if (action === 'watch-notify') value = { shown: true };
                else throw Error('Unexpected ' + action);
                active++;
                peak = Math.max(active, peak);
                setTimeout(() => {
                  active--;
                  workInspectorPanelReply(JSON.stringify({ id, value, error }));
                }, 1);
              },
            },
          },
        };
        workInspectorPanelMount(html);
      },
      { html, values, live, topic, a, b, project },
    );
    const f = page.frameLocator('iframe'),
      $ = (q) => f.locator(q),
      click = (q) => $(q).click(),
      tab = (id) => click(`[data-view="${id}"]`);
    const row = (text) => $('#deskRows article').filter({ hasText: text }),
      stats = () => $('#numbers strong').allTextContents();
    const shot = async (name) => {
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') });
    };
    const count = (name) => page.evaluate((n) => calls.filter((c) => c.action === n).length, name);
    await $('#deskMeta')
      .filter({ hasText: /已关联 2\/4/ })
      .waitFor();
    assert.match(await $('#deskMeta').innerText(), /1 未关联 · 1 处读取失败/);
    assert.deepEqual(await stats(), ['2', '1', '1', '2']);
    assert.ok(await page.evaluate(() => peak <= 3));
    for (const name of ['flow-open', 'bot-open', 'watch-git', 'watch-notify', 'bots-set'])
      assert.equal(await count(name), 0);
    await shot('bot-desk');
    await page.evaluate(
      (k) => values[k].items.push({ id: '5'.repeat(32), text: '历史任务', batch: 'old' }),
      queue,
    );
    await click('#reload');
    await $('#deskMeta')
      .filter({ hasText: /已关联 2\/4/ })
      .waitFor();
    await tab('goals');
    await row('历史任务').getByText('已派发 · 进度未知').waitFor();
    await row('核对订单折扣').getByText('已交付 1/3').waitFor();
    await tab('work');
    await row('代码审查 · 主对话').getByText('未关联', { exact: true }).waitFor();
    await row('测试设计 · 主对话').getByText('进度读取失败', { exact: true }).waitFor();
    await row('测试设计 · 发布验证').getByText('暂无批次', { exact: true }).waitFor();
    await row('代码审查 · 主对话').getByText('关联对话').click();
    await $('#deskNotice')
      .filter({ hasText: /未写入草稿/ })
      .waitFor();
    assert.deepEqual(await page.evaluate(() => calls.find((c) => c.action === 'bot-open').args), {
      key: a,
      title: 'Bot · 代码审查',
      tools: 'read',
      model: profiles[0].model,
    });
    await tab('alerts');
    await row('审查员').getByText('查看审批').click();
    await page.waitForFunction(() => calls.some((c) => c.action === 'flow-open'));
    assert.deepEqual(await page.evaluate(() => calls.find((c) => c.action === 'flow-open').args), {
      id: 'run',
      source: topic,
      index: 0,
    });
    await page.evaluate(() => live.workers[0].attempt++);
    await row('审查员').getByText('查看审批').click();
    await $('#deskNotice')
      .filter({ hasText: /任务已变化/ })
      .waitFor();
    assert.equal(await count('flow-open'), 1);
    await page.evaluate(() => (live.workers[0].state = 'done'));
    await page.clock.fastForward(5200);
    await $('#numbers strong').first().filter({ hasText: '1' }).waitFor();
    await tab('teams');
    await row('发布检查组').waitFor();
    assert.doesNotMatch(await $('#deskRows').textContent(), /12345678-1234-1234-1234-123456789abc/);
    await tab('memory');
    assert.equal(await $('#deskRows .info').first().isVisible(), false);
    await $('#deskRows summary').first().click();
    await $('#deskRows').getByText('订单金额以分为单位。').waitFor();
    await tab('people');
    await $('#searchDesk').fill('测试');
    assert.equal(await $('#deskRows article').count(), 1);
    await $('#searchDesk').fill('');
    await $('#filterBot').selectOption(a);
    await row('审查项目改动').getByText('＋ 目标').last().click();
    assert.equal(await $('#destination').inputValue(), topic);
    await $('#goalText').fill('补充退款金额边界用例');
    await require('./theme.cjs')(page, $, () => shot('desk-dark'));
    assert.equal(await $('#goalText').inputValue(), '补充退款金额边界用例');
    await click('#saveGoal');
    await $('#deskNotice')
      .filter({ hasText: /已加入/ })
      .waitFor();
    assert.equal(await page.evaluate((k) => values[k].items.length, queue), 4);
    await click('#newGoal');
    await $('#destination').selectOption(topic);
    await $('#goalText').fill('补充退款金额边界用例');
    await click('#saveGoal');
    await $('#deskNotice')
      .filter({ hasText: /已在队列中/ })
      .waitFor();
    assert.equal(await count('bots-set'), 1);
    await click('#cancelGoal');
    await tab('goals');
    await row('补充退款金额边界用例').waitFor();
    await page.setViewportSize({ width: 310, height: 740 });
    assert.ok(await $('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
    await tab('watch');
    await $('#jobs')
      .getByText(/没有可见变更/)
      .waitFor();
    assert.equal(await count('watch-git'), 1);
    await tab('home');
    const settled = () => $('#dashboard[aria-busy=false]').waitFor();
    await settled();
    const polls = await count('flow-state');
    for (let i = 0; i < 13; i++) {
      await page.clock.fastForward(5100);
      await settled();
    }
    assert.ok((await count('flow-state')) > polls);
    assert.equal(await count('watch-git'), 1);
    await page.evaluate(() => (window.hold = true));
    await page.clock.fastForward(5100);
    await page.waitForFunction(() => !!window.finish);
    await page.evaluate(() => {
      switchProject('two');
      window.finish();
    });
    await $('#deskRows')
      .getByText(/请在 Bots 新建/)
      .waitFor();
    assert.equal(await $('#deskRows article').count(), 0);
    assert.equal(await $('#goalText').inputValue(), '');
    await page.evaluate((k) => {
      window.hold = false;
      values[k].push(values[k][0]);
      switchProject('one');
    }, project);
    await $('#result')
      .filter({ hasText: /标识异常/ })
      .waitFor();
    assert.ok(await $('#dashboard').isHidden());
    await page.evaluate(
      ({ project, queue, rules }) => {
        values[project].pop();
        values[queue].project = 'another';
        values[rules][0].failed = true;
        values[rules][0].result = '巡检失败';
      },
      { project, queue, rules },
    );
    await click('#reload');
    await $('#deskRows')
      .getByText(/队列读取失败/)
      .waitFor();
    await row('巡检异常').waitFor();
    assert.doesNotMatch(await $('#deskRows').textContent(), /退款金额/);
    await page.evaluate((k) => (values[k][0].tools = 'none'), project);
    await tab('people');
    const opens = await count('bot-open');
    await row('审查项目改动').getByText('打开对话').first().click();
    await $('#deskNotice')
      .filter({ hasText: /成员配置已更新/ })
      .waitFor();
    assert.equal(await count('bot-open'), opens);
    await page.evaluate(() => switchProject('remote', false));
    await $('#result')
      .filter({ hasText: /本机项目/ })
      .waitFor();
    assert.ok(await $('#dashboard').isHidden());
    await require('./long.cjs')({ page, $, click, tab, row, count, shot, topic, queue, project, profiles });
    await require('./abilities.cjs')({
      page,
      $,
      click,
      tab,
      row,
      count,
      shot,
      project,
      profiles,
      bridge,
      read,
    });
    await require('./organization.cjs')({page,$,click,tab,count,shot,project,profiles,topic,a,b});
    assert.deepEqual(errors, []);
    console.log(
      'Project dashboard tabs, approval freshness, filters, queues, watch opt-in and workspace isolation passed',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
