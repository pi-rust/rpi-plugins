// Run with Playwright and the native WorkrPi panel bridge. All data is local.
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const root = process.argv[3] || path.resolve(__dirname, '..');
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'plugin.json')));
const component = JSON.parse(fs.readFileSync(path.join(root, 'panels/component.json')));
const html = fs.readFileSync(path.join(root, 'panels/bots.html'), 'utf8');
const bridge = fs.readFileSync(process.argv[2], 'utf8');
const enhanced = !!component.actions['bot-open'];
const planning = !!component.actions.plan;
assert.equal(planning, !!component.actions['flow-start']);
if (planning) assert.deepEqual(component.actions.plan, { capability: 'desktop.agent.run', localOnly: true });
const persistent = !!component.actions['bots-set'];
assert.equal(component.version, manifest.version);
assert.ok(!manifest.contributions.some((c) => c.slot.startsWith('composer.')));
assert.ok(!manifest.contributions.some((c) => ['home.cards', 'project.tree.actions'].includes(c.slot)));
if(planning){
  const rail=manifest.contributions.filter(c=>c.slot==='sidebar.rail.actions');
  assert.equal(rail.length,1);
  assert.equal(rail[0].scope,'project');
  assert.equal(rail[0].icon,'workflow');
  assert.deepEqual(rail[0].action,{type:'openPanel',target:'board'});
  const navigation=manifest.contributions.find(c=>c.id==='flow-navigation');
  assert.equal(navigation.fields[0].default,false);
  assert.equal(navigation.fields.find(f=>f.id==='excerpts').default,false);
  assert.deepEqual(manifest.contributions.find(c=>c.id==='extract').when,{section:navigation.id,field:'excerpts',equals:true});
  assert.equal(manifest.contributions.filter(c=>c.slot==='inspector.tabs'&&!c.when).length,8);
  for(const c of manifest.contributions.filter(c=>c.slot==='sidebar.entries'))
    assert.deepEqual(c.when,{section:navigation.id,field:navigation.fields[0].id,equals:true});
  // The only session integrations are three explicit links to the existing Flow panel.
  const related=manifest.contributions.filter(c=>c.slot.startsWith('conversation.')||c.slot.startsWith('session.'));
  assert.deepEqual(related.map(({id,slot,scope,action})=>({id,slot,scope,action})),[
    ['flow-tree','conversation.subagent.tree'],['flow-goal','conversation.goal.status'],
    ['flow-plan','conversation.plan.actions']
  ].map(([id,slot])=>({id,slot,scope:'session',action:{type:'runAction',target:'flow'}})));
  assert.equal(component.actions.take.capability,'desktop.takeUiAction');
}
const slots = ['sidebar.entries'];
if (enhanced) {
  slots.push('project.create.actions', 'project.row.menu');
  assert.equal(manifest.contributions.find((c) => c.slot === 'project.row.menu').title, '新建 Bot');
  assert.deepEqual(component.actions['bot-open'], {
    capability: 'desktop.openProjectSession',
    localOnly: true,
  });
  assert.deepEqual(component.actions.models, { capability: 'desktop.listProjectModels', localOnly: true });
  if (!component.actions['flow-start'])
    assert.ok(Object.values(component.actions).every((a) => !a.capability.includes('AgentFlow')));
}
for (const slot of slots) {
  const item = manifest.contributions.find((c) => c.slot === slot);
  assert.equal(item.scope, 'project');
  assert.equal(item.action.target, 'bots');
}
assert.equal(manifest.contributions.find((c) => c.id === 'bots').scope, 'project');
assert.equal(manifest.contributions.find((c) => c.id === 'flow').scope, 'session');
assert.ok(Buffer.byteLength(html) <= 65536);
(async () => {
  const browser = await require('playwright')[process.env.BROWSER || 'chromium'].launch({
    executablePath: process.env.BROWSER_BIN,
  });
  try {
    const page = await browser.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2 });
    const errors = [];
    page.on('pageerror', (err) => errors.push(err.message));
    page.setDefaultTimeout(3500);
    await page.setContent(
      '<style>body{margin:0}iframe{border:none;width:100%;height:100vh}</style><body></body>',
    );
    await page.addScriptTag({ content: bridge });
    await page.evaluate(
      ({ html, actions }) => {
        window.workspace = {
          nodeId: 'local',
          local: true,
          connected: true,
          project: { id: 'project1', name: '发布工作台' },
        };
        window.values = {};
        window.drafts = [];
        window.homes = [];
        window.entries = [];
        window.plans = [];
        window.requests = [];
        window.proposal = {
          text: JSON.stringify({
            tasks: [
              { role: '逻辑审查', task: '核对结算规则', deps: [] },
              { role: '测试审查', task: '核对边界用例', deps: [] },
              { role: '汇总', task: '合并证据与建议', deps: [1, 2] },
            ],
          }),
          truncated: false,
        };
        window.workers = [];
        window.batches = {};
        window.webkit = {
          messageHandlers: {
            workInspectorPanel: {
              postMessage(raw) {
                if (raw === 'ready') return;
                const { action, id, arguments: args } = JSON.parse(raw);
                let value;
                if (!actions[action]) throw Error('Missing grant for ' + action);
                if (action === 'workspace') value = { value: workspace };
                else if (action === 'bots-get')
                  value = { found: args.key in values, value: values[args.key] };
                else if (action === 'bots-set') {
                  if (args.key === 'flow.focus.v1') window.focusHint = args.value;
                  else if (args.key.startsWith('flow.team.v1:') || args.key.startsWith('flow.goals.v1:'))
                    values[args.key] = args.value;
                  else
                    values[args.key] = args.value.map((v) => Object.fromEntries(Object.entries(v).reverse()));
                  value = { stored: true };
                } else if (action === 'entries') {
                  entries = args.items;
                  value = { count: entries.length };
                } else if (action === 'flow-state') {
                  value = args.history
                    ? [{ id: 'old', goal: '上次核对', done: 1, total: 1 }]
                    : batches[args.source] || null;
                } else if (action === 'plan') {
                  requests.push(args);
                  value = window.invalidPlan || proposal;
                  if (window.hold) {
                    window.deliver = () => workInspectorPanelReply(JSON.stringify({ id, value }));
                    return;
                  }
                } else if (action === 'flow-start') {
                  plans.push(args);
                  value = { id: 'active' };
                  batches[args.source] = {
                    id: 'active',
                    goal: args.goal,
                    workers: [
                      {
                        role: '开发',
                        state: 'done',
                        session: 'worker-1',
                        attempt: 1,
                        text: 'review note',
                        deliveryReport: '交付自测通过',
                      },
                      {
                        role: '复核',
                        state: 'approval',
                        attempt: 1,
                        session: 'worker-2',
                        text: '申请读取 README',
                      },
                    ],
                  };
                } else if (action === 'flow-open') {
                  workers.push(args);
                  value = { opened: true };
                } else if (action === 'models' && Object.keys(args).length === 0) {
                  value = {
                    models: [
                      { id: 'analyst', provider: 'fixture' },
                      { id: 'reviewer', provider: 'fixture' },
                    ],
                  };
                } else if (action === 'bot-open') {
                  homes.push(args);
                  value = { opened: true, inserted: !!args.draft };
                } else if (action === 'draft') {
                  drafts.push(args.text);
                  value = { inserted: true };
                } else throw Error(action);
                workInspectorPanelReply(JSON.stringify({ id, value }));
              },
            },
          },
        };
        workInspectorPanelMount(html);
      },
      { html, actions: component.actions },
    );
    const frame = page.frameLocator('iframe'),
      $ = (q) => frame.locator(q),
      click = (q) => $(q).click();
    const switchProject = (id, nodeId = 'local', projectAction) =>
      page.evaluate(
        ({ id, nodeId, projectAction }) => {
          workspace = {
            projectAction,
            nodeId,
            local: nodeId === 'local',
            connected: true,
            project: { id, name: id === 'project1' ? '发布工作台' : '新项目' },
          };
          workInspectorPanelEvent(
            JSON.stringify({ type: 'hostState', field: 'workspace', value: workspace }),
          );
        },
        { id, nodeId, projectAction },
      );
    const shot = async (name) => {
      if (process.env.SHOTS && persistent)
        await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') });
    };
    await $('#editor').waitFor();
    await click('#presets button:first-child');
    await $('#notes').fill('报告附上文件位置。');
    await require('./theme.cjs')(page, $, () => shot('bot-dark'));
    assert.equal(await $('#notes').inputValue(), '报告附上文件位置。');
    await shot('bot-create');
    await click('#save');
    await $('#job').waitFor();
    assert.equal(await page.evaluate(() => drafts.length), 0);
    await click('#add');
    await click('#presets button:first-child');
    await click('#save');
    await frame.getByText('当前项目已有同名 Bot。').waitFor();
    await click('#presets button:nth-child(2)');
    if (enhanced) {
      await click('#models');
      await $('#model').selectOption({ label: 'fixture / analyst' });
      await $('#tools').selectOption('none');
    }
    await click('#save');
    await $('#job').waitFor();
    assert.equal(await $('.person').count(), 2);
    await $('#task').fill('检查登录流程的边界情况。');
    await $('.person').first().click();
    assert.equal(await $('#task').inputValue(), '');
    assert.match(await $('#role').innerText(), /报告附上文件位置/);
    await $('.person').last().click();
    assert.equal(await $('#task').inputValue(), '检查登录流程的边界情况。');
    await shot('bot-task');
    if (persistent) {
      await click('#memoryLabel');
      await $('#memo').fill('约'.repeat(401));
      await click('#saveMemo');
      await frame.getByText(/记忆最多 1200/).waitFor();
      await $('#memo').fill('金额单位为分。');
      await click('#saveMemo');
      await frame.getByText(/已保存记忆/).waitFor();
      assert.equal(await $('#task').inputValue(), '检查登录流程的边界情况。');
      await $('.person').first().click();
      assert.equal(await $('#memo').inputValue(), '');
      await $('.person').last().click();
      assert.equal(await $('#memo').inputValue(), '金额单位为分。');
      await click('#memoryLabel');
      await $('#memo').fill('暂时调整');
      await click('#saveMemo');
      await frame.getByText(/已保存记忆/).waitFor();
      await click('#memoryLabel');
      await click('#previousMemo');
      assert.equal(await $('#memo').inputValue(), '金额单位为分。');
      assert.equal(await page.evaluate(() => Object.values(values)[0][1].memory), '暂时调整');
      await click('#saveMemo');
      await frame.getByText(/已保存记忆/).waitFor();
    } else assert.equal(await $('#memory').isVisible(), false);
    if (enhanced) {
      assert.equal(await $('#send').isVisible(), false);
      await click('#open');
      await frame.getByText('已打开专属对话。').waitFor();
      const home = await page.evaluate(() => homes[0]);
      assert.equal(home.tools, 'none');
      assert.equal(home.model.id, 'analyst');
      assert.match(home.key, /^[a-f0-9]{32}$/);
      assert.match(home.draft, /登录流程/);
      assert.match(home.draft, /金额单位为分/);
      assert.match(home.draft, /你是本项目的 Bot「测试设计」/);
      assert.equal(home.title, 'Bot · 测试设计');
      assert.equal(home.onlyIfEmpty, false);
      assert.deepEqual(Object.keys(home).sort(), ['draft', 'key', 'model', 'onlyIfEmpty', 'title', 'tools']);
      await click('#open');
      await page.waitForFunction(() => homes.length === 2);
      const reopened = await page.evaluate(() => homes[1]);
      assert.equal(reopened.onlyIfEmpty, true);
      assert.equal(reopened.key, home.key);
      assert.doesNotMatch(reopened.draft, /登录流程/);
      await page.waitForFunction(() => entries.length === 2);
      assert.equal(await page.evaluate(() => entries[1].id), home.key);
      await $('#task').fill('主对话中的内容');
      await click('#newTopic');
      await $('#topicTitle').fill('登录验证');
      await click('#saveTopic');
      await frame.getByText('已保存专题。打开后会创建独立对话。').waitFor();
      assert.equal(await $('#task').inputValue(), '');
      await $('#task').fill('检查错误处理');
      await click('#open');
      await frame.getByText('已打开专属对话。').waitFor();
      const topic = await page.evaluate(() => homes[2]);
      assert.ok(topic.key.startsWith(home.key + '_'));
      assert.match(topic.title, /登录验证/);
      assert.match(topic.draft, /金额单位为分/);
      assert.equal(await $('#workers').isVisible(), !!component.actions['flow-start']);
      if (component.actions['flow-start']) {
        await $('#task').fill('核对发布说明');
        await $('#strategy').selectOption('review');
        await click('#delegate');
        await $('#priority').getByText('需要你处理 · 1').waitFor();
        await frame.getByText('交付自测通过').waitFor();
        const plan = await page.evaluate(() => plans[0]);
        assert.equal(plan.source, topic.key + ':none');
        assert.equal(plan.tasks[1].tools, 'none');
        assert.deepEqual(plan.tasks[1].deps, [1]);
        assert.equal(plan.tasks[0].model.id, 'analyst');
        assert.equal(await page.evaluate(() => homes.at(-1).draft), undefined);
        await shot('bot-hub');
        await frame.getByText('查看审批').click();
        await page.waitForFunction(() => workers.length === 1);
        assert.deepEqual(await page.evaluate(() => workers[0]), {
          source: plan.source,
          id: 'active',
          index: 1,
        });
        await frame.getByText('摘录到记忆').click();
        assert.match(await $('#memo').inputValue(), /交付自测通过/);
        assert.equal(await page.evaluate(() => Object.values(values)[0][1].memory), '金额单位为分。');
        await click('#discardMemo');
        assert.equal(await $('#memo').inputValue(), '金额单位为分。');
        await click('#memoryLabel');
        await $('#task').fill('检查订单折扣与测试是否一致');
        for (const reply of [
          { text: 'bad' },
          { text: '{}', truncated: true },
          { text: JSON.stringify({ tasks: [{ role: 'bad', task: 'x', deps: [1] }] }) },
          { text: JSON.stringify({ tasks: [{ role: 'bad', task: 'x', deps: [], tools: 'develop' }] }) },
        ]) {
          await page.evaluate((r) => (window.invalidPlan = r), reply);
          await click('#makePlan');
          await frame.getByText(/未派发/).waitFor();
          assert.equal(await $('#planBox').isVisible(), false);
        }
        await page.evaluate(() => delete window.invalidPlan);
        await click('#makePlan');
        await $('#planBox').waitFor();
        assert.equal(await $('#planned article').count(), 3);
        assert.equal(await $('#planned input:checked').count(), 2);
        assert.equal(await $('#planned select option').count(), 3);
        assert.equal(await page.evaluate(() => plans.length), 1);
        const request = await page.evaluate(() => requests.at(-1));
        assert.deepEqual(Object.keys(request).sort(), ['model', 'prompt']);
        assert.match(request.prompt, /金额单位为分/);
        assert.doesNotMatch(request.prompt, /交付自测通过/);
        await $('#task').fill('检查订单的满减规则与测试覆盖');
        assert.equal(await $('#planBox').isVisible(), false);
        await click('#makePlan');
        await $('#planned article').first().waitFor();
        await $('#planned textarea').first().fill('a'.repeat(2401));
        await click('#dispatchPlan');
        await frame.getByText(/计划超过 2400/).waitFor();
        assert.equal(await page.evaluate(() => plans.length), 1);
        await $('#planned textarea').first().fill('核对满 10000 分的折扣边界');
        await $('#parallel').selectOption('1');
        const beforeSize = await $('#planSize').textContent();
        await $('#reviewAll').check();
        assert.notEqual(await $('#planSize').textContent(), beforeSize);
        assert.ok(await $('#reviewHint').isVisible());
        await $('#planned input:checked').last().uncheck();
        await $('#planBox').evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await shot('bot-planning');
        await page.setViewportSize({ width: 310, height: 740 });
        assert.ok(await $('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
        await click('#dispatchPlan');
        await page.waitForFunction(() => plans.length === 2);
        const run = await page.evaluate(() => plans[1]);
        assert.equal(run.source, topic.key + ':none');
        assert.equal(run.parallel, 1);
        assert.equal(run.tasks.length, 4);
        assert.deepEqual(run.tasks.at(-1).deps, [1, 2, 3]);
        assert.equal(run.tasks.at(-1).role, '交付复核');
        assert.deepEqual(run.tasks[2].deps, [1]);
        assert.equal(run.tasks[0].task, '核对满 10000 分的折扣边界');
        assert.ok(run.tasks.every((t) => t.tools === 'none' && t.model.id === 'analyst'));
        assert.match(run.goal, /金额单位为分/);
        await $('#planBox').waitFor({ state: 'hidden' });
        assert.equal(await frame.getByText('写入主对话草稿').count(), 0);
        await page.evaluate((source) => {
          const rows = batches[source].workers;
          rows[0].deliveryReport = '交付摘要' + '测'.repeat(3000);
          rows[1].state = 'failed';
          rows[1].text = '缺少证据';
          batches[source].coordinator = {
            remaining: 2,
            busy: false,
            advice: { summary: '需要验证异常分支', replies: [{ worker: 2, text: '补充失败日志' }] },
          };
        }, run.source);
        await click('#refreshHome');
        await frame.getByText('查看批次汇总').click();
        await frame.getByText(/完成 1\/2/).waitFor();
        const count = await page.evaluate(() => homes.length);
        await page.evaluate((source) => (batches[source].id = 'replacement'), run.source);
        await frame.getByText('写入主对话草稿').click();
        await frame.getByText(/批次已变化/).waitFor();
        assert.equal(await page.evaluate(() => homes.length), count);
        await click('#refreshHome');
        await $('#activity details:not([open])').waitFor();
        await frame.getByText('写入主对话草稿').click();
        await frame.getByText(/汇总已写入主对话草稿/).waitFor();
        const summary = await page.evaluate(() => homes.at(-1));
        assert.equal(summary.key, home.key);
        assert.equal(summary.title, home.title);
        assert.ok(Buffer.byteLength(summary.draft) <= 8192);
        assert.match(summary.draft, /交付摘要/);
        assert.match(summary.draft, /执行失败\n缺少证据/);
        assert.doesNotMatch(summary.draft, /review note|�/);
        assert.equal(await $('#topic').inputValue(), topic.key.split('_')[1]);
        await frame.getByText('协调者建议 · 补充失败日志').waitFor();
        await frame.getByText('需要验证异常分支').waitFor();
        await page.evaluate((source) => batches[source].workers[1].attempt++, run.source);
        await frame.getByText('前往原地重试').click();
        await frame.getByText(/批次或任务已变化/).waitFor();
        assert.equal(await page.evaluate(() => window.focusHint), undefined);
        await click('#refreshHome');
        await frame.getByText('前往原地重试').click();
        await page.waitForFunction(() => window.focusHint?.index === 1);
        const hint = await page.evaluate(() => window.focusHint);
        assert.deepEqual(hint, { id: 'replacement', attempt: 2, index: 1, state: 'failed', time: hint.time });
        assert.equal(await page.evaluate(() => homes.at(-1).key), topic.key);
        assert.equal(await page.evaluate(() => homes.at(-1).draft), undefined);
        await frame.getByText('前往复核设置').click();
        await page.waitForFunction(() => window.focusHint?.index === 8);
        assert.equal(await page.evaluate(() => plans.length), 2);
        await $('#task').fill('专题保留');
      }
      await $('#topic').selectOption('');
      assert.equal(await $('#task').inputValue(), '主对话中的内容');
      assert.equal(await $('#activity article').count(), 0);
      if (planning) {
        await $('#otherTopics').getByText('待处理 1 · 完成 1/2').waitFor();
        await $('#otherTopics button').click();
        assert.equal(await $('#task').inputValue(), '专题保留');
        await $('#topic').selectOption('');
        await $('#otherTopics button').waitFor();
        assert.equal(await $('#task').inputValue(), '主对话中的内容');
        await $('#conversations').evaluate((e) => e.scrollIntoView({ block: 'start' }));
        await shot('bot-inbox');
      }
      for (const i of [0, 1]) {
        await page.evaluate((i) => {
          workspace.projectEntry = { id: entries[i].id, sequence: i + 1 };
          workInspectorPanelEvent(
            JSON.stringify({ type: 'hostState', field: 'workspace', value: workspace }),
          );
        }, i);
        await frame.getByText(i ? '交给 测试设计' : '交给 代码审查').waitFor();
      }
      assert.equal(await $('#task').inputValue(), '主对话中的内容');

      assert.equal(await page.evaluate(() => drafts.length), 0);
    } else {
      await click('#send');
      await page.waitForFunction(() => drafts.length === 1);
      const plan = JSON.parse((await page.evaluate(() => drafts[0])).split('\n').at(-1));
      assert.equal(plan.mode, 'read');
      assert.equal(plan.tasks[0].role, '测试设计');
      assert.match(plan.tasks[0].task, /登录流程/);
      if (persistent) assert.match(plan.tasks[0].task, /金额单位为分/);
    }
    await click('#edit');
    await $('#name').fill('回归 <img>');
    await click('#save');
    await $('#job').waitFor();
    assert.equal(await $('img').count(), 0);
    await page.setViewportSize({ width: 310, height: 740 });
    assert.ok(await $('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
    if (planning) {
      await click('#edit');
      await $('#tools').selectOption('edit');
      await click('#save');
      await $('#job').waitFor();
      await $('#task').fill('只读规划');
      await click('#makePlan');
      await $('#planBox').waitFor();
      assert.deepEqual(await $('#planned select').evaluateAll((nodes) => nodes.map((n) => n.value)), [
        'read',
        'read',
        'read',
      ]);
      assert.equal(await $('#reviewAll').isChecked(), false);
      await $('#planned select').first().selectOption('edit');
      await click('#discardPlan');
      await page.evaluate(
        () =>
          (window.invalidPlan = {
            text: JSON.stringify({
              tasks: Array.from({ length: 8 }, (_, i) => ({ role: '测试' + i, task: '执行', deps: [] })),
            }),
          }),
      );
      await click('#makePlan');
      await $('#planBox').waitFor();
      assert.equal(await $('#reviewAll').isVisible(), false);
      await click('#discardPlan');
      await page.evaluate(() => {
        delete window.invalidPlan;
        window.hold = true;
      });
      await $('#task').fill('切换前请求');
      await click('#makePlan');
      await page.waitForFunction(() => !!window.deliver);
    }
    await switchProject('project2');
    await $('#editor').waitFor();
    assert.equal(await $('.person').count(), 0);
    if (planning) {
      await page.evaluate(() => window.deliver());
      assert.equal(await $('#planBox').isVisible(), false);
      assert.equal(await page.evaluate(() => plans.length), 2);
    }
    await switchProject('project1', 'other');
    await frame.getByText('发布工作台').waitFor();
    assert.equal(await $('.person').count(), 0);
    if (persistent) {
      if (enhanced) {
        await switchProject('project1', 'local', 'bots-menu');
        await frame.getByRole('heading', { name: '新建 Bot' }).waitFor();
        assert.equal(await $('#name').inputValue(), '');
        assert.equal(await $('#purpose').inputValue(), '');
        assert.equal(await $('.person').count(), 2);
        await click('#cancel');
      } else await switchProject('project1');
      await $('#job').waitFor();
      assert.equal(await $('.person').count(), 2);
      await $('.person').last().click();
      assert.equal(await $('#memo').inputValue(), '金额单位为分。');
      if (planning) {
        await page.evaluate(() => {
          window.hold = false;
          delete window.invalidPlan;
        });
        await require('./teams.cjs')({ page, frame, $, click, switchProject, shot, root, bridge });
      }
      await $('.person').first().click();
      await click('#edit');
      await click('#remove');
      assert.equal(await $('.person').count(), 2);
      await click('#remove');
      await $('#job').waitFor();
      assert.equal(await $('.person').count(), 1);
      await page.evaluate(() => {
        values[Object.keys(values)[0]] = [];
      });
      await click('#edit');
      await click('#save');
      await $('#reload').waitFor();
      await click('#reload');
      await frame.getByText('创建第一个 Bot').waitFor();
    }
    if (planning)
      await require('./queue.cjs')({
        browser,
        bridge,
        html,
        flowHtml: fs.readFileSync(path.join(root, 'panels/flow.html'), 'utf8'),
        shotDir: process.env.SHOTS,
      });
    else assert.equal(await $('#queue').isVisible(), false);
    assert.deepEqual(errors, []);
    console.log('Bots panel passed', manifest.version, persistent ? 'persistent' : 'volatile');
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
