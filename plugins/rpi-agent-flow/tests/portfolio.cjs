const assert = require('node:assert/strict');
module.exports = async ({
  getPage,
  $,
  count,
  shot,
  mount,
  project,
  queue,
  source,
  team,
  values,
  read,
  a,
  b,
}) => {
  const html = read('panels/roadmap.html'),
    fixture = structuredClone(values),
    second = b + ':none',
    third = a + ':edit',
    key = project.replace('bots.v1', 'portfolio.v1'),
    mail = project.replace('bots.v1', 'mail.v1'),
    time = Date.parse('2027-01-03T09:00:00Z');
  const goal = {
      id: '1'.repeat(32),
      text: '实现订单分币校验',
      batch: 'dev01',
      workflow: { time, title: '实现与验收' },
    },
    qa = { id: '2'.repeat(32), text: '独立核对退款与跨月场景' },
    docs = { id: '3'.repeat(32), text: '发布验收报告与迁移说明' };
  fixture[queue] = { project, items: [goal] };
  fixture['flow.goals.v1:' + second] = { project, items: [qa] };
  fixture['flow.goals.v1:' + third] = { project, items: [docs] };
  fixture['flow.long.v1:' + source] = {
    project,
    source,
    objective: '交付订单退款能力',
    calls: 0,
    steps: [{ id: goal.id, text: goal.text }],
  };
  fixture['flow.team.v1:' + source] = { batch: goal.batch, team, members: [a, b] };
  const address = (i, topic = '') => ({
    key: fixture[project][i].key,
    tools: fixture[project][i].tools,
    topic,
    name: fixture[project][i].name,
    title: topic ? '订单发布' : '主对话',
  });
  fixture[mail] = {
    project,
    items: [
      {
        id: '4'.repeat(32),
        kind: 'review',
        created: time + 1,
        from: address(0, 'd'.repeat(32)),
        goal: goal.id,
        batch: goal.batch,
        text: '核对退款用例',
        to: [{ ...address(1), id: '5'.repeat(32), answer: '已核对覆盖范围', replied: time + 2 }],
      },
    ],
  };
  const live = {
    id: goal.batch,
    goal: goal.text,
    workers: fixture[project].map((bot, i) => ({
      role: bot.name,
      state: i ? 'running' : 'done',
      attempt: 1,
      text: '不显示原始报告',
      session: 'private-session',
      deps: [],
    })),
  };
  const idle = () => $('#planPage[aria-busy=false]').waitFor(),
    click = async (id) => {
      await $('#' + id).click();
      await idle();
    },
    state = (re) => $('#checkStatus').filter({ hasText: re }).waitFor(),
    notice = (re) => $('#projectStatus').filter({ hasText: re }).waitFor(),
    record = () => getPage().evaluate((k) => values[k], key),
    open = async (data, batches = { [source]: live }) => {
      await mount(data, html);
      await getPage().evaluate((m) => (window.bySource = m), batches);
      await click('projectTab');
    },
    check = async () => {
      await $('#checkBudget').selectOption('1');
      await click('checkProject');
      await state(/结束|暂停/);
    };
  await open(fixture);
  await click('editProject');
  await $('#projectGoal').fill('退款项目上线 · 交付实现、独立验收和发布说明');
  for (const name of [source, second, third]) {
    await $('#projectSource').selectOption(name);
    await click('attachItem');
  }
  const cards = $('#projectDraft article');
  assert.equal(await cards.count(), 3);
  for (const index of [1, 2]) {
    await cards
      .nth(index)
      .getByText(/前置交付/)
      .click();
    for (const el of await cards.nth(index).locator('input').all()) await el.check();
  }
  await $('#projectDraft').evaluate((el) => el.scrollIntoView());
  await shot('project-dependencies');
  await cards.first().getByText('移除').click();
  await notice(/先取消/);
  assert.equal(await cards.count(), 3);
  await click('conversationTab');
  await notice(/先保存/);
  await click('saveProject');
  await state(/已恢复/);
  const saved = await record();
  assert.deepEqual(
    saved.links.map((r) => r.deps),
    [[], [1], [1, 2]],
  );
  assert.doesNotMatch(
    JSON.stringify(saved),
    /private-session|原始报告|个人记忆|grant|remaining|已核对覆盖范围/,
  );
  const rows = () => $('#projectRows article');
  assert.equal(await $('#projectRows [data-phase=blocked]').count(), 2);
  assert.match(await rows().first().innerText(), /交付小组/);
  assert.match(await rows().first().innerText(), /里程碑 1/);
  assert.match(await $('#projectLog').innerText(), /已核对覆盖范围/);
  await $('.projectGraph summary').click();
  await $('.projectGraph button').nth(2).click();
  assert.equal(await $('.projectGraph .upstream').count(), 2);
  assert.equal(await $('.projectGraph path.hot').count(), 3);
  await shot('project-graph');
  await $('.projectGraph').getByText('定位所选任务').click();
  assert.ok(
    await rows()
      .nth(2)
      .evaluate((el) => el === document.activeElement),
  );
  await $('.projectGraph summary').click();
  await $('#projectNote').fill('先验收退款边界，再发布说明。');
  await click('saveNote');
  await state(/已恢复/);
  assert.match(await $('#projectLog').innerText(), /发布说明/);
  const restored = await getPage().evaluate(() => values);
  await getPage().setViewportSize({ width: 410, height: 1150 });
  await $('body').evaluate(() => scrollTo(0, 0));
  await shot('project-overview');
  await getPage().setViewportSize({ width: 310, height: 740 });
  assert.ok(await $('body').evaluate((el) => el.scrollWidth <= innerWidth));
  await $('#checkBudget').selectOption('3');
  await click('checkProject');
  await state(/剩余 2/);
  await getPage().evaluate((s) => (bySource[s].workers[1].state = 'done'), source);
  await getPage().clock.fastForward(16000);
  await state(/剩余 1/);
  assert.equal(await rows().nth(1).getAttribute('data-phase'), 'ready');
  assert.equal(await rows().nth(2).getAttribute('data-phase'), 'blocked');
  await getPage().clock.fastForward(16000);
  await state(/检查结束/);
  const reads = await count('flow-state');
  await getPage().clock.fastForward(32000);
  assert.equal(await count('flow-state'), reads);
  await getPage().evaluate((s) => (bySource[s].workers[1].state = 'approval'), source);
  await click('checkProject');
  await state(/风险暂停/);
  assert.match(await rows().first().innerText(), /待审批/);
  await getPage().evaluate(() => {
    window.hold = 'flow-state';
    window.release = null;
  });
  await click('checkProject');
  await getPage().waitForFunction(() => !!window.release);
  await click('pauseProject');
  await getPage().evaluate(() => {
    window.hold = null;
    release();
  });
  await state(/已暂停/);
  assert.equal(await count('plan'), 0);
  assert.equal(await count('flow-start'), 0);
  assert.equal(await count('bot-open'), 0);
  await open(restored);
  await state(/已恢复/);
  assert.equal(await $('#checkBudget').inputValue(), '1');
  assert.equal(await count('bots-set'), 0);
  assert.equal(await (await record()).notes.length, 1);
  await rows().first().getByText('查看对话规划').click();
  await idle();
  assert.equal(await $('#longSource').inputValue(), source);
  assert.match(await $('#track').innerText(), /实现订单/);
  await click('projectTab');
  await state(/已恢复/);
  await getPage().evaluate((k) => (values[k].items[0].text = '同编号的新目标'), queue);
  await check();
  await state(/风险暂停/);
  assert.doesNotMatch(await rows().first().innerText(), /同编号的新目标/);
  await open(restored);
  await state(/已恢复/);
  await click('editProject');
  await $('#projectGoal').fill('不覆盖另一窗口');
  await getPage().evaluate((k) => (values[k].objective = '其他窗口保存的目标'), key);
  await click('saveProject');
  await notice(/其他窗口/);
  assert.equal((await record()).objective, '其他窗口保存的目标');
  await getPage().evaluate(() => change('another'));
  await $('#result')
    .filter({ hasText: /创建成员/ })
    .waitFor();
  assert.equal(await $('#projectGoal').inputValue(), '');
  assert.equal(await $('#projectRows').textContent(), '');
  const both = structuredClone(restored),
    work = structuredClone(live),
    assess = structuredClone(live);
  work.workers[1].state = 'done';
  Object.assign(assess, { id: 'qa02', goal: qa.text });
  assess.workers.reverse();
  assess.workers[0].state = 'done';
  assess.workers[1].state = 'running';
  const team2 = '9'.repeat(32);
  both[project][1].teams = [{ id: team2, name: '独立验收组', members: [b, a] }];
  both['flow.team.v1:' + second] = { team: team2, batch: assess.id, members: [b, a] };
  both['flow.goals.v1:' + second].items[0].batch = assess.id;
  await open(both, { [source]: work, [second]: assess });
  await state(/已恢复/);
  assert.match(await rows().nth(1).innerText(), /独立验收组/);
  assert.match(await rows().nth(1).innerText(), /前置 #1 已交付/);
  await $('#projectLog summary').first().click();
  assert.match(await $('#projectLog').innerText(), /第 1 次/);
  await $('#projectLog').evaluate((el) => el.scrollIntoView());
  await shot('project-log');
  assert.equal(await rows().nth(1).getAttribute('data-phase'), 'active');
  assert.equal(await rows().nth(2).getAttribute('data-phase'), 'blocked');
  assert.doesNotMatch(await $('#portfolio').textContent(), /private-session|原始报告|个人记忆/);
  await getPage().setViewportSize({ width: 960, height: 1010 });
  await $('body').evaluate(() => scrollTo(0, 0));
  await shot('project-teams');
  await getPage().evaluate(
    ({ k, s }) => {
      values[k].items[0].batch = 'new';
      bySource[s].id = 'new';
    },
    { k: 'flow.goals.v1:' + second, s: second },
  );
  await check();
  assert.match(await rows().nth(1).innerText(), /批次回执已变化/);
  await getPage().evaluate(
    ({ k, s }) => {
      values[k].items[0].batch = 'qa02';
      bySource[s].id = 'qa02';
    },
    { k: 'flow.goals.v1:' + second, s: second },
  );
  await getPage().evaluate((s) => (bySource[s].workers[1].state = 'done'), second);
  await check();
  assert.equal(await rows().nth(2).getAttribute('data-phase'), 'ready');
  await getPage().evaluate(
    (s) => (bySource[s].integration = { verification: { status: 'failed' } }),
    source,
  );
  await check();
  assert.match(await rows().first().innerText(), /验收异常/);
  assert.match(await rows().nth(1).innerText(), /前置未交付/);
  await getPage().evaluate(
    ({ source, goal, time }) => {
      bySource[source] = null;
      window.historyList = [
        { id: goal.batch, goal: goal.text, total: 2, done: 2, waiting: 0, updated: time },
      ];
    },
    { source, goal, time },
  );
  await check();
  assert.match(await rows().first().innerText(), /历史快照/);
  assert.equal(await rows().first().getAttribute('data-phase'), 'risk');
  await getPage().evaluate(
    ({ source, time, goal }) => {
      const steps = values['flow.long.v1:' + source].steps;
      Object.assign(steps[0], { summary: '阶段核验已通过', at: time, batch: goal.batch });
      steps.push({ id: 'c'.repeat(32), text: '另一阶段' });
    },
    { source, time, goal },
  );
  await check();
  assert.match(await rows().first().innerText(), /历史交付 · 已复盘/);
  assert.match(await $('#projectLog').innerText(), /阶段核验已通过/);
  await getPage().evaluate((k) => (values[k].items[0].due = Date.now() - 60000), 'flow.goals.v1:' + third);
  await check();
  assert.match(await rows().nth(2).innerText(), /已逾期/);
  await getPage().evaluate((k) => (values[k].items[0].ticket = 'f'.repeat(32)), 'flow.goals.v1:' + third);
  await check();
  assert.match(await rows().nth(2).innerText(), /派发回执/);
  await getPage().evaluate(() => {
    window.hold = 'flow-state';
    window.release = null;
  });
  await click('checkProject');
  await getPage().waitForFunction(() => !!window.release);
  await getPage().evaluate(() => {
    change('another');
    release();
  });
  await $('#result')
    .filter({ hasText: /创建成员/ })
    .waitFor();
  assert.equal(await $('#projectLog').textContent(), '');
  assert.equal(await count('bots-set'), 0);
  await open(restored);
  await state(/已恢复/);
  await click('editProject');
  await cardsAfterReload();
  async function cardsAfterReload() {
    const list = $('#projectDraft article');
    await list
      .last()
      .getByText(/前置交付/)
      .click();
    await list.last().locator('input').last().uncheck();
    await list.nth(1).getByText('移除').click();
    assert.equal(await list.count(), 2);
    await click('saveProject');
    await state(/已恢复/);
    assert.deepEqual((await record()).links[1].deps, [1]);
  }
  await open(restored);
  await state(/已恢复/);
  await getPage().evaluate(() => {
    window.hold = 'flow-state';
    window.release = null;
  });
  await click('checkProject');
  await getPage().waitForFunction(() => !!window.release);
  await getPage().evaluate((k) => {
    values[k].items[0].text = '迟到时替换';
    window.hold = null;
    release();
  }, queue);
  await state(/风险暂停/);
  assert.match(await rows().first().innerText(), /检查期间/);
  await open(restored);
  await state(/已恢复/);
  await $('#checkBudget').selectOption('6');
  await click('checkProject');
  await state(/剩余 5/);
  await $('#portfolio').evaluate(() => window.dispatchEvent(new Event('pagehide')));
  await state(/已暂停/);
  const stopped = await count('flow-state');
  await getPage().clock.fastForward(50000);
  assert.equal(await count('flow-state'), stopped);
  await require('./theme.cjs')(getPage(), $, () => shot('project-dark'));
  await require('./project-reports.cjs')({
    getPage,
    $,
    count,
    shot,
    mount,
    project,
    queue,
    source,
    second,
    third,
    both,
    work,
    assess,
    key,
    read,
  });
  const invalid = structuredClone(restored);
  invalid[key].links[0].deps = [2];
  await open(invalid);
  await notice(/依赖异常/);
  assert.ok(await $('#editProject').isDisabled());
  assert.equal(await count('bots-set'), 0);
  console.log(
    'Project plan DAG, multi-source progress, logs, budget, pause, remount, conflicts and isolation passed',
  );
};
