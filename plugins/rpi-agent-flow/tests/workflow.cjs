const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const root = process.argv[3],
  read = (name) => fs.readFileSync(path.join(root, name), 'utf8'),
  bridge = fs.readFileSync(process.argv[2], 'utf8');
const manifest = JSON.parse(read('plugin.json')),
  component = JSON.parse(read('panels/component.json')),
  html = read('panels/workflow.html');
assert.equal(manifest.contributions.find((x) => x.id === 'workflow-open').action.target, 'workflow');
assert.equal(manifest.contributions.find((x) => x.id === 'workflow').scope, 'project');
assert.equal(component.panels.find((x) => x.id === 'workflow').entry, 'workflow.html');
assert.ok(Buffer.byteLength(html) <= 65536);
const a = 'a'.repeat(32),
  b = 'b'.repeat(32),
  team = 'c'.repeat(32),
  topic = 'd'.repeat(32),
  rev = 'e'.repeat(32),
  project = JSON.stringify(['bots.v1', 'local', 'one']);
const source = a + '_' + topic + ':edit',
  queue = 'flow.goals.v1:' + source,
  store = project.replace('bots.v1', 'pipelines.v1'),
  facts = project.replace('bots.v1', 'facts.v1');
const values = {
  [project]: [
    {
      name: '交付负责人',
      key: a,
      purpose: '核对发布',
      memory: '个人记忆',
      tools: 'edit',
      model: { provider: 'fixture', id: 'lead' },
      chats: [{ id: topic, title: '订单发布' }],
      teams: [{ id: team, name: '交付小组', members: [a, b] }],
    },
    {
      name: '独立评审',
      key: b,
      purpose: '复核',
      tools: 'none',
      model: { provider: 'fixture', id: 'review' },
    },
  ],
  [queue]: { project, items: [{ id: '1'.repeat(32), text: '验证订单满减和退款边界', refs: [rev], rank: 2, due: 1799150400000 }] },
  [facts]: { project, items: [{ rev, state: 'active', text: '金额以分为单位。' }] },
};
const setup = ({ html, values, project, queue, facts }) => {
  Object.assign(window, {
    values,
    workspace: { nodeId: 'local', local: true, connected: true, project: { id: 'one', name: '订单服务' } },
    live: null,
    calls: [],
    historyList: [],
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
          else if (action === 'bots-get') value = { found: args.key in values, value: values[args.key] };
          else if (action === 'bots-set') {
            if (window.failReceipt && args.key === queue && args.value.items.at(-1).batch === 'another-run')
              error = '模拟存储失败';
            else {
              values[args.key] = args.value;
              if (window.loseStartup && args.key.startsWith(window.loseStartup)) {window.loseStartup=null;error='写入回执中断';}
              else if (window.loseFirst && args.key === queue) error = '模拟已入队但丢失回执';
              else value = { stored: true };
            }
          } else if (action === 'plan' && window.answer) {
            value = { text: JSON.stringify(window.answer) };
          } else if (action === 'bot-open') {
            if (window.expire) values[facts].items[0].state = 'expired';
            if (window.cancelOpen) error = '已取消打开会话。';
            else value = { opened: true };
          } else if (action === 'flow-state') {
            if (window.unlinked) error = '请先打开专属对话。';
            else value = args.history ? historyList : window.bySource ? bySource[args.source] || null : live;
          } else if (action === 'flow-start') {
            if (!values['flow.goals.v1:' + args.source].items.some((i) => i.ticket)) throw Error('Missing queue reservation');
            if (window.cancel) error = '已取消，未提交操作。';
            else {
              value = { id: window.failReceipt ? 'another-run' : 'new-run' };
              if(window.concurrentTeam)values['flow.team.v1:'+args.source]={batch:'elsewhere'};
              live = {
                id: value.id,
                goal: args.goal,
                workers: args.tasks.map((t, i) => ({
                  ...t,
                  attempt: 1,
                  session: 'worker' + i,
                  state: i ? 'waiting' : 'approval',
                })),
              };
              if (window.lost) error = '回执中断';
            }
          } else if (action === 'flow-open') value = { opened: true };
          else if (action === 'watch-notify') value = { shown: true };
          else throw Error('Unexpected ' + action);
          if (window.hold === action) {
            window.release = () => workInspectorPanelReply(JSON.stringify({ id, value, error }));
            return;
          }
          workInspectorPanelReply(JSON.stringify({ id, value, error }));
        },
      },
    },
  };
  workInspectorPanelMount(html);
};
(async () => {
  const browser = await require('playwright').chromium.launch(),
    errors = [];
  let page;
  try {
    const $ = (q) => page.frameLocator('iframe').locator(q),
      idle = () => $('#studio[aria-busy=false]').waitFor(),
      click = async (q) => {
        await $(q).click();
        await idle();
      },
      tab = (id) => click(`[data-tab=${id}]`);
    const count = (name) => page.evaluate((n) => calls.filter((x) => x.action === n).length, name),
      notice = (p) => $('#result').filter({ hasText: p }).waitFor();
    const shot = async (n) => {
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, n + '.png') });
    };
    async function mount(initial, markup = html) {
      const state = initial || (page ? await page.evaluate(() => values) : values);
      if (page) await page.close();
      page = await browser.newPage({
        viewport: { width: 398, height: 900 },
        deviceScaleFactor: 2,
        timezoneId: 'Asia/Shanghai',
      });
      page.setDefaultTimeout(4500);
      page.on('pageerror', (e) => errors.push(e.message));
      await page.clock.install({ time: new Date('2027-01-04T01:00:00Z') });
      await page.setContent(
        '<style>body{margin:0}iframe{width:100%;height:100vh;border:none}</style><body></body>',
      );
      await page.addScriptTag({ content: bridge });
      await page.evaluate(setup, { html: markup, values: state, project, queue, facts });
      if (markup === html) await idle();
      else if(markup===read('panels/knowledge.html'))await $('#page[aria-busy=false]').waitFor();
      else if(markup===read('panels/inbox.html'))await $('#mail[aria-busy=false]').waitFor();
      else await $('#planPage[aria-busy=false]').waitFor();
    }
    const select = async (id, value) => {
      await $('#' + id).selectOption(value);
      await idle();
    };
    const task = () => page.evaluate((q) => values[q].items[0], queue);
    async function useTemplate() {
      await select('templates', 'agent-flow/verify');
      await click('#apply');
      await tab('execute');
      await select('scope', source);
      await select('team', team);
    }
    await require('./kickoff.cjs')({getPage:()=>page,$,idle,click,count,shot,mount,project,values,read,notice});
    const multiple = structuredClone(values);
    multiple[queue].items.push({ id: '7'.repeat(32), text: '只检查发布说明' });
    await mount(multiple);
    await useTemplate();
    await $('#assign select').first().selectOption('edit');
    await click('#preview');
    await select('goal', '7'.repeat(32));
    assert.ok(await $('#review').isHidden());
    assert.deepEqual(await $('#assign select').evaluateAll((list) => list.map((el) => el.value)), [
      'read',
      'none',
    ]);
    await click('#preview');
    assert.doesNotMatch(await $('#detail').innerText(), /读写|金额以分/);
    await $('#assign select').first().selectOption('edit');
    await click('#new summary');
    await $('#text').fill('新增只读目标');
    await click('#enqueue');
    assert.equal(await $('#assign select').first().inputValue(), 'read');
    assert.equal(await count('flow-start'), 0);
    await mount(values);
    assert.equal(await $('#graph .wave').count(), 3);
    assert.equal(await count('bot-open'), 0);
    await shot('bot-workflow');
    await click('#exchange summary');
    await click('#export');
    const template = JSON.parse(await $('#json').inputValue());
    assert.equal(template.definition.steps[0].arguments.action, 'plan');
    assert.deepEqual(template.definition.steps[0].arguments.goal, { $input: '/goal' });
    assert.doesNotMatch(JSON.stringify(template), /个人记忆|fixture|金额以分|订单发布/);
    if (process.env.SHOTS)
      fs.writeFileSync(path.join(process.env.SHOTS, 'workflow.json'), JSON.stringify(template));
    for (const edit of [
      (v) => (v.definition.steps[0].tool = 'other'),
      (v) => (v.definition.steps[0].arguments.action = 'run'),
      (v) => (v.definition.steps[0].arguments.tasks[0].deps = [2]),
      (v) => (v.definition.steps[0].arguments.tasks[1].model = 'other'),
    ]) {
      const v = structuredClone(template);
      edit(v);
      await $('#json').fill(JSON.stringify(v));
      await click('#import');
      await notice(/仅接受/);
    }
    await $('#json').fill(JSON.stringify(template));
    await click('#import');
    await notice(/草稿/);
    await $('#title').fill('日常交付');
    await click('#copy');
    await notice(/v1/);
    await $('#steps input[type=checkbox]').first().uncheck();
    await click('#save');
    await notice(/v2/);
    assert.equal(await page.evaluate((k) => values[k][0].version, store), 2);
    await click('#add');
    await $('#steps .step').first().getByText('移除').click();
    assert.equal(await $('#steps .step').count(), 4);
    assert.equal(await count('flow-start'), 0);
    await mount();
    assert.equal(await $('#templates option').count(), 4);
    await $('#templates').selectOption({ index: 3 });
    await click('#apply');
    await tab('execute');
    await select('scope', source);
    await page.evaluate((k) => values[k][0].version++, store);
    await click('#preview');
    await notice(/模板已更新/);
    await page.evaluate((k) => values[k][0].version--, store);
    await tab('editor');
    await select('templates', 'agent-flow/verify');
    await tab('execute');
    await notice(/并载入/);
    await tab('editor');
    await useTemplate();
    assert.equal(await $('#assign select').nth(1).inputValue(), 'none');
    assert.equal(await $('#assign select').nth(1).locator('option').count(), 1);
    assert.equal(await $('#assign select').first().inputValue(), 'read');
    await $('#assign select').first().selectOption('edit');
    await click('#preview');
    assert.match(await $('#detail').innerText(), /金额以分/);
    assert.doesNotMatch(await $('#detail').innerText(), /个人记忆/);
    await require('./theme.cjs')(page, $, () => shot('workflow-dark'));
    assert.ok(await $('#review').isVisible());
    await page.evaluate((k) => (values[k][1].tools = 'read'), project);
    await click('#launch');
    await notice(/成员配置已更新/);
    assert.equal(await count('bot-open'), 0);
    await page.evaluate((k) => (values[k][1].tools = 'none'), project);
    await click('#preview');
    await page.evaluate(() => (window.expire = true));
    await click('#launch');
    await notice(/知识已变/);
    assert.equal(await count('flow-start'), 0);
    assert.ok(!(await task()).ticket);
    await page.evaluate((k) => {
      window.expire = false;
      values[k].items[0].state = 'active';
      window.cancel = true;
    }, facts);
    await click('#preview');
    await click('#launch');
    await notice(/已取消/);
    assert.ok(!(await task()).ticket);
    assert.equal((await task()).rank, 2);
    assert.equal((await task()).due, 1799150400000);
    await page.evaluate(() => (window.cancel = false));
    await click('#preview');
    await click('#launch');
    await notice(/已启动/);
    const plan = await page.evaluate(() => calls.filter((x) => x.action === 'flow-start').at(-1).args);
    assert.equal(plan.source, source);
    assert.deepEqual(
      plan.tasks.map((w) => [w.role, w.tools, w.deps, w.model.id]),
      [
        ['交付负责人', 'edit', [], 'lead'],
        ['独立评审', 'none', [1], 'review'],
      ],
    );
    assert.equal((await task()).workflow.id, 'agent-flow/verify');
    assert.equal((await task()).batch, 'new-run');
    assert.equal((await task()).rank, 2);
    assert.equal((await task()).due, 1799150400000);
    assert.doesNotMatch(JSON.stringify(plan), /1799150400000/);
    assert.equal(await page.evaluate((k) => values['flow.team.v1:' + k].team, source), team);
    await $('#runs').getByText('查看审批').click();
    await idle();
    assert.equal(await count('flow-open'), 1);
    await page.evaluate(() => live.workers[0].attempt++);
    await $('#runs').getByText('查看审批').click();
    await notice(/任务已变化/);
    assert.equal(await count('flow-open'), 1);
    // Simulate a slow background read. Navigation must remain usable, and a
    // response for the old context must not replace the newly selected queue.
    await page.evaluate(() => (window.hold = 'flow-state'));
    await page.clock.fastForward(6200);
    await page.waitForFunction(() => !!window.release);
    assert.equal(await $('#studio').evaluate((el) => el.inert), false);
    assert.equal(await $('#reload').isEnabled(), true);
    await tab('execute');
    await select('scope', a + ':edit');
    await page.evaluate(() => {
      window.hold = null;
      release();
      window.release = null;
    });
    await page.clock.fastForward(7000);
    assert.equal(await $('#scope').inputValue(), a + ':edit');
    assert.equal(await $('#goal option').count(), 0);
    assert.equal(await $('#runs article').count(), 0);
    await select('scope', source);
    await tab('monitor');
    await page.evaluate(() => {
      live.workers[0].state = 'failed';
      live.workers[1].state = 'blocked';
    });
    await page.clock.fastForward(6200);
    await $('#runs').getByText('阻塞', { exact: true }).waitFor();
    await tab('execute');
    await click('#new summary');
    await $('#text').fill('重核订单');
    await click('#enqueue');
    await page.evaluate(() => (window.lost = true));
    await click('#preview');
    await click('#launch');
    await notice(/回执不确定/);
    assert.equal(await count('flow-start'), 3);
    await mount();
    await tab('monitor');
    await select('scope', source);
    await $('#runs')
      .getByText(/回执待核对/)
      .waitFor();
    assert.equal(await count('flow-start'), 0);
    await page.evaluate(() => (window.historyList = [{ id: 'new-run', done: 2, total: 2 }]));
    await click('#refresh');
    await $('#runs')
      .getByText(/历史快照/)
      .waitFor();
    await page.evaluate(() => (window.unlinked = true));
    await click('#refresh');
    assert.match(await $('#coverage').textContent(), /进度未知/);
    await tab('execute');
    await click('#new summary');
    await $('#text').fill('最后一步');
    await click('#enqueue');
    await click('#preview');
    await page.evaluate(() => {
      window.failReceipt = true;
      window.unlinked = false;
    });
    await click('#launch');
    await notice(/勿重复启动/);
    assert.equal(await count('flow-start'), 1);
    assert.ok(await page.evaluate((k) => values[k].items.at(-1).ticket, queue));
    await mount();
    await tab('execute');
    await select('scope', source);
    await click('#new summary');
    await $('#text').fill('切换工作区');
    await click('#enqueue');
    await click('#preview');
    await page.evaluate(() => (window.hold = 'bot-open'));
    await $('#launch').click();
    await page.waitForFunction(() => !!window.release);
    await page.evaluate(() => {
      change('other');
      release();
    });
    await idle();
    assert.equal(await $('#templates option').count(), 3);
    assert.equal(await $('#scope option').count(), 0);
    assert.equal(await count('flow-start'), 0);
    await page.setViewportSize({ width: 310, height: 730 });
    assert.ok(await $('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
    await page.evaluate(() => change('remote', false));
    await notice(/本机项目/);
    assert.ok(await $('#studio').isHidden());
    await mount(values);
    await require('./automation.cjs')({
      page,
      $,
      click,
      tab,
      select,
      count,
      notice,
      shot,
      project,
      queue,
      source,
      team,
      facts,
      a,
      b,
    });
    await require('./followup.cjs')({getPage:()=>page,$,click,tab,select,count,notice,shot,mount,project,source,queue,values,team,a,b,facts,read});
    await require('./dispatch.cjs')({
      getPage: () => page,
      $,
      click,
      tab,
      select,
      count,
      notice,
      shot,
      mount,
      project,
      source,
      values,
      team,
      a,
      b,
    });
    await require('./portfolio.cjs')({getPage:()=>page,$,count,shot,mount,project,queue,source,team,values,read,a,b});
    await require('./roadmap.cjs')({
      getPage: () => page,
      $,
      click,
      tab,
      select,
      count,
      notice,
      shot,
      mount,
      project,
      queue,
      source,
      team,
      facts,
      values,
      read,
      manifest,
      component,
    });
    await require('./team-cycle.cjs')({getPage:()=>page,$,count,shot,mount,project,queue,source,team,values,read,a,b,facts});
    assert.deepEqual(errors, []);
    console.log(
      'Workflow templates, revision, dependencies, permissions, preview, approval, progress and recovery passed',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
