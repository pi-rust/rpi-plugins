const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const root = process.argv[3],
  read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const html = read('panels/board.html'),
  bridge = fs.readFileSync(process.argv[2], 'utf8');
const manifest = JSON.parse(read('plugin.json')),
  spec = JSON.parse(read('panels/component.json'));
assert.ok(Buffer.byteLength(html) <= 65536);
assert.equal(spec.panels.find((p) => p.id === 'board').entry, 'board.html');
assert.equal(manifest.contributions.find((i) => i.id === 'board').scope, 'project');
assert.equal(manifest.contributions.find((i) => i.id === 'board-open').action.target, 'board');
const a = 'a'.repeat(32),
  b = 'b'.repeat(32),
  d = 'd'.repeat(32),
  t = 'c'.repeat(32),
  g = '1'.repeat(32),
  team = 'e'.repeat(32),
  rid = '2'.repeat(32);
const project = JSON.stringify(['bots.v1', 'local', 'one']),
  mail = project.replace('bots.v1', 'mail.v1');
const topic = `${a}_${t}:read`,
  from = 'flow.goals.v1:' + topic,
  dest = 'flow.goals.v1:' + b + ':none';
const profiles = [
  {
    key: a,
    name: '项目经理',
    purpose: '发布交付',
    tools: 'read',
    model: { id: 'lead', provider: 'fixture' },
    chats: [{ id: t, title: '结算模块' }],
    teams: [{ id: team, name: '发布小组', members: [b, d] }],
  },
  { key: b, name: '测试设计', purpose: '边界用例', tools: 'none' },
  { key: d, name: '代码评审', purpose: '审查变更', tools: 'edit' },
];
const now = Date.parse('2027-01-04T01:00:00Z');
const values = {
  [project]: profiles,
  [from]: {
    project,
    items: [
      { id: g, text: '验收满减边界', batch: 'run-1' },
      { id: '3'.repeat(32), text: '核对退款规则' },
      { id: '4'.repeat(32), text: '核对旧订单', batch: 'past' },
    ],
  },
  [dest]: { project, items: [{ id: rid, text: '复核满减算法', batch: 'run-2' }] },
  ['flow.team.v1:' + topic]: { batch: 'run-1', team, members: [b, d] },
  ['flow.long.v1:' + topic]: {
    project,
    source: topic,
    objective: '完成结算发布',
    calls: 1,
    steps: [
      { id: '7'.repeat(32), text: '提取规则', summary: '规则已确认', batch: 'before', at: now - 3600000 },
      { id: g, text: '验收满减边界' },
    ],
  },
  [mail]: {
    project,
    items: [
      {
        id: '8'.repeat(32),
        created: now - 2100000,
        kind: 'review',
        from: { key: a, name: profiles[0].name, topic: t, title: '结算模块', tools: 'read' },
        goal: g,
        batch: 'run-1',
        text: '复核满减算法',
        to: [
          {
            id: rid,
            key: b,
            name: profiles[1].name,
            topic: '',
            title: '主对话',
            tools: 'none',
            accepted: now - 1900000,
            answer: '已补充边界用例',
            replied: now - 500000,
          },
          { id: '9'.repeat(32), key: d, name: profiles[2].name, topic: '', title: '主对话', tools: 'edit' },
        ],
      },
    ],
  },
};
const live = {
  [topic]: {
    id: 'run-1',
    goal: '验收满减边界\nBot 职责与已确认的项目约定：私有提示',
    workers: [
      { role: '测试设计', state: 'approval', attempt: 1, session: 'private-worker', deps: [], start: 0 },
      { role: '代码评审', state: 'waiting', attempt: 1, deps: [1] },
    ],
  },
  [b + ':none']: {
    id: 'run-2',
    goal: '复核满减算法',
    workers: [{ role: '分析', state: 'running', attempt: 1, deps: [], start: 500 }],
  },
};
const setup = ({ html, values, live, topic, a, d, now }) => {
  Object.assign(window, {
    values,
    live,
    workspace: { nodeId: 'local', local: true, connected: true, project: { id: 'one', name: '订单服务' } },
    calls: [],
    peak: 0,
    active: 0,
  });
  window.change = (id, local = true) => {
    workspace = { ...workspace, local, project: { id, name: id } };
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
          else if (action === 'bots-get') {
            value = { found: args.key in values, value: values[args.key] };
            if(window.delayKey===args.key){
              const reply=JSON.stringify({id,value});
              window.deliver=()=>workInspectorPanelReply(reply);
              window.delayKey=null;
              return;
            }
          }
          else if (action === 'bots-set') {
            if(window.rejectWrite)error='存储失败';
            else {values[args.key]=args.value;value={stored:true};}
          } else if (action === 'bot-open') {
            if (window.cancel) error = '已取消打开会话。';
            else {
              window.linked = true;
              value = { opened: true };
            }
          } else if (action === 'flow-open') value = { opened: true };
          else if (action === 'flow-state') {
            if ((args.source === a + ':read' && !window.linked) || (window.expired && args.source === topic))
              error = '请先打开专属对话。';
            else if (args.source === d + ':edit' && !window.recovered) error = '模拟失败';
            else if (args.history)
              value =
                args.source === topic
                  ? [{ id: 'past', goal: '核对旧订单', done: 2, total: 2, updated: now - 900000 }]
                  : [];
            else value = live[args.source] || null;
            if (window.hold && args.source === topic) {
              window.release = () => workInspectorPanelReply(JSON.stringify({ id, value }));
              return;
            }
          } else throw Error('Unexpected action ' + action);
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
};
(async () => {
  const browser = await require('playwright').chromium.launch(),
    errors = [];
  try {
    const page = await browser.newPage({
      viewport: { width: 390, height: 850 },
      deviceScaleFactor: 2,
      timezoneId: 'Asia/Shanghai',
    });
    page.setDefaultTimeout(4800);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.install({ time: new Date(now) });
    await page.setContent(
      '<style>body{margin:0}iframe{width:100%;height:100vh;border:none}</style><body></body>',
    );
    await page.addScriptTag({ content: bridge });
    await page.evaluate(setup, { html, values, live, topic, a, d, now });
    const $ = (q) => page.frameLocator('iframe').locator(q),
      click = (q) => $(q).click(),
      idle = () => $('#board[aria-busy=false]').waitFor();
    const refresh = async () => {
      await click('#reload');
      await idle();
    };
    const count = (name) => page.evaluate((n) => calls.filter((c) => c.action === n).length, name);
    const shot = async (name) => {
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') });
    };
    const total = async () => Number(await $('#stages button strong').first().innerText());
    const lane = (id) => $('#lanes [data-lane=' + id + ']');
    await idle();
    assert.ok(await $('#center').isVisible());
    await click('[data-view=tasks]');
    assert.equal(await total(), 5);
    assert.match(await $('#coverage').innerText(), /2\/4 已关联 · 1 未关联/);
    assert.ok(await page.evaluate(() => peak <= 3));
    assert.equal(await count('bot-open'), 0);
    assert.equal(await count('bots-set'), 0);
    assert.match(await lane('approval').innerText(), /依赖 #1 待审批/);
    assert.match(await lane('unknown').innerText(), /历史快照/);
    assert.doesNotMatch(await $('#board').textContent(), /私有提示|private-worker/);
    await lane('approval').locator('summary').click();
    await refresh();
    assert.equal(
      await lane('approval')
        .locator('details')
        .evaluate((el) => el.open),
      false,
    );
    await lane('approval').locator('summary').click();
    await page.evaluate(() => (window.recovered = true));
    await refresh();
    await shot('bot-board');
    await click('#stages [data-lane=approval]');
    assert.equal(await $('#lanes article').count(), 1);
    await click('#reset');
    await $('#goal').selectOption(topic + '/long');
    assert.equal(await total(), 3);
    await click('#reset');
    await page.setViewportSize({ width: 1100, height: 740 });
    await shot('board-wide');
    await page.setViewportSize({ width: 390, height: 850 });
    await $('#group').selectOption(a + '/' + team);
    assert.equal(await total(), 3);
    await $('#person').selectOption(b);
    assert.equal(await total(), 2);
    await $('#topic').selectOption(topic);
    await $('#goal').selectOption(topic + '/' + g);
    assert.equal(await total(), 2);
    await click('#reset');
    await $('#query').fill('旧订单');
    assert.equal(await total(), 1);
    await click('#reset');
    await click('[data-view=load]');
    await $('#content article')
      .filter({ hasText: '测试设计' })
      .getByText(/需处理 1/)
      .waitFor();
    assert.match(await $('#content').innerText(), /未归属 Worker/);
    await click('[data-view=history]');
    assert.match(await $('.event').first().innerText(), /提交答复/);
    assert.match(await $('.event').last().innerText(), /里程碑复盘/);
    await require('./theme.cjs')(page, $, () => shot('board-dark'));
    await click('[data-view=tasks]');
    await lane('approval').getByText('查看审批').click();
    await page.waitForFunction(() => calls.some((c) => c.action === 'flow-open'));
    await idle();
    assert.deepEqual(await page.evaluate(() => calls.find((c) => c.action === 'flow-open').args), {
      id: 'run-1',
      source: topic,
      index: 0,
    });
    await page.evaluate((t) => live[t].workers[0].attempt++, topic);
    await lane('approval').getByText('查看审批').click();
    await $('#result')
      .filter({ hasText: /任务已变化/ })
      .waitFor();
    await idle();
    assert.equal(await count('flow-open'), 1);
    await click('#coverage');
    await $('#scopes').getByText('关联对话', { exact: true }).first().click();
    await $('#coverage').filter({ hasText: /4\/4/ }).waitFor();
    await idle();
    assert.deepEqual(await page.evaluate(() => calls.find((c) => c.action === 'bot-open').args), {
      key: a,
      title: 'Bot · 项目经理',
      tools: 'read',
      model: profiles[0].model,
    });
    await click('#coverage');
    await page.evaluate((t) => {
      live[t].workers[0].state = 'failed';
      live[t].workers[0].text = '测试返回错误';
      live[t].workers[1].state = 'blocked';
    }, topic);
    await page.clock.fastForward(7100);
    await lane('blocked').waitFor();
    await idle();
    assert.match(await lane('blocked').innerText(), /依赖 #1 失败/);
    await page.evaluate((t) => live[t].workers.forEach((w) => (w.state = 'done')), topic);
    await refresh();
    await lane('done').waitFor();
    await page.evaluate((t) => {
      live[t].storage_error = 'error';
    }, topic);
    await refresh();
    await lane('blocked').waitFor();
    if (process.env.BOARD_NATIVE_LOG) {
      const data = fs
        .readFileSync(process.env.BOARD_NATIVE_LOG, 'utf8')
        .split('\n')
        .find((line) => line.startsWith('Team '));
      const native = JSON.parse(data.slice(5));
      await page.evaluate(({ t, native }) => (live[t] = native), { t: topic, native });
      await refresh();
      assert.match(await lane('blocked').innerText(), /team-fixture/);
      assert.match(await lane('blocked').innerText(), /依赖 #1 已交付 · #2 已交付/);
      assert.match(await lane('blocked').innerText(), /已交付 4\/5/);
      await click('[data-view=history]');
      await $('#content summary')
        .filter({ hasText: /team-fixture/ })
        .click();
      assert.match(await $('#content').innerText(), /#5 missing · 失败/);
      await click('[data-view=tasks]');
      await page.evaluate(({ t, b }) => (live[t] = b), { t: topic, b: live[topic] });
      await refresh();
    }
    await page.evaluate(
      ({ topic, mail }) => {
        values[mail].project = 'foreign';
        live[topic].workers[0].state = 'question';
        live[topic].workers[0].text = '请确认订单范围';
      },
      { topic, mail },
    );
    await refresh();
    await $('#warning')
      .filter({ hasText: /协作记录读取失败/ })
      .waitFor();
    assert.equal(await total(), 4);
    await lane('blocked').getByText('前往答复').waitFor();
    await page.evaluate(() => (window.expired = true));
    await refresh();
    assert.equal(await lane('blocked').count(), 0);
    assert.match(await lane('unknown').innerText(), /未关联/);
    await page.evaluate(
      ({ project, dest }) => {
        window.expired = false;
        values[project][0].teams[0].members.reverse();
        values[dest].project = 'another';
      },
      { project, dest },
    );
    await refresh();
    await click('#coverage');
    assert.match(await $('#scopes').innerText(), /原团队已变化/);
    assert.match(await $('#scopes').innerText(), /队列读取失败/);
    await click('#coverage');
    await page.setViewportSize({ width: 310, height: 720 });
    assert.ok(await $('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
    await page.evaluate(() => (window.hold = true));
    await click('#reload');
    await page.waitForFunction(() => !!window.release);
    await page.evaluate(() => {
      change('other');
      release();
    });
    await $('#content')
      .getByText(/请先在 Bots/)
      .waitFor();
    assert.equal(await $('#stages button').count(), 0);
    assert.doesNotMatch(await $('#board').textContent(), /旧订单|项目经理|提交答复/);
    await page.evaluate(() => change('remote', false));
    await $('#result')
      .filter({ hasText: /本机项目/ })
      .waitFor();
    assert.ok(await $('#board').isHidden());
    await require('./center.cjs')({browser,bridge,setup,values,live,topic,a,b,d,from,now,project,mail,read,errors});
    assert.deepEqual(errors, []);
    console.log(
      'Board filters, dependency states, collaboration history, attribution, approval checks and isolation passed',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
