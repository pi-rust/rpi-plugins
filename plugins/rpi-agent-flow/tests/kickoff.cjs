const assert = require('node:assert/strict');
module.exports = async ({ getPage, $, idle, click, count, shot, mount, project, values, read, notice }) => {
  const plan = project.replace('bots.v1', 'portfolio.v1'),
    key = project.replace('bots.v1', 'kickoff.v1'),
    archive = project.replace('bots.v1', 'project-reports.v1'),
    store = project.replace('bots.v1', 'pipelines.v1'),
    objective = '核对订单满减规则，验证一万元整和跨月退款的边界。',
    state = () => getPage().evaluate(() => structuredClone(window.values)),
    press = async (name) => {
      await $('#kickoff').getByRole('button', { name, exact: true }).click();
      await idle();
    },
    open = async (d = {}, id = 'dev') => {
      await mount(d);
      await click('#startProject');
      await $('#startScene').selectOption(id);
      await $('#startText').fill(objective);
      return getPage();
    },
    next = () => press('选择成员'),
    review = () => press('核对启动内容'),
    save = () => press('确认保存并预览'),
    checkSize = async (width, height = 950) => {
      await getPage().setViewportSize({ width, height });
      assert.ok(await $('body').evaluate((el) => el.scrollWidth <= innerWidth));
    };
  let p = await open();
  assert.equal(await $('#startScene option').count(), 4);
  await checkSize(390);
  await shot('kickoff-requirement');
  await next();
  await checkSize(310);
  await checkSize(880, 740);
  await require('./theme.cjs')(p, $, () => shot('kickoff-roster'));
  await $('#startName1').fill('开发工程师');
  await review();
  await notice(/名称重复/);
  await $('#startName1').fill('质量保障');
  await press('上一步');
  assert.equal(await $('#startText').inputValue(), objective);
  await next();
  assert.equal(await $('#startName1').inputValue(), '质量保障');
  await review();
  await checkSize(390, 820);
  await shot('kickoff-confirm');
  assert.equal(await count('bots-set'), 0);
  await save();
  await notice(/已载入首阶段/);
  await $('#review').waitFor();
  const saved = await state(),
    source = saved[plan].links[0].source,
    q = 'flow.goals.v1:' + source,
    long = 'flow.long.v1:' + source;
  assert.equal(saved[project].length, 3);
  assert.equal(saved[project][0].teams.length, 1);
  assert.equal(saved[store].length, 1);
  assert.equal(saved[key], null);
  assert.equal(saved[long].steps[0].id, saved[q].items[0].id);
  assert.equal(saved[plan].links[0].id, saved[q].items[0].id);
  assert.equal(await $('#scope').inputValue(), source);
  assert.equal(await $('#team').inputValue(), saved[project][0].teams[0].id);
  assert.deepEqual(await $('#assign select').evaluateAll((els) => els.map((x) => x.value)), [
    'read',
    'read',
    'read',
  ]);
  for (const name of ['plan', 'flow-start', 'bot-open', 'watch-notify', 'draft'])
    assert.equal(await count(name), 0);
  await click('#launch');
  await notice(/已启动批次/);
  assert.equal(await count('flow-start'), 1);
  assert.equal(await count('bot-open'), 1);
  const launch = await p.evaluate(() => calls.find((x) => x.action === 'flow-start').args);
  assert.deepEqual(
    launch.tasks.map((t) => t.deps),
    [[], [], [1, 2]],
  );
  assert.equal(launch.goal, objective);
  const active = await state();
  assert.equal(active[q].items[0].batch, 'new-run');
  assert.equal(active['flow.team.v1:' + source].members.length, 3);
  const live = await p.evaluate(() => {
    live.workers.forEach((w, i) => {
      w.state = 'done';
      w.text = '公开交付 ' + i;
    });
    return live;
  });
  await mount(active, read('panels/knowledge.html'));
  p = getPage();
  await p.evaluate((x) => (window.live = x), live);
  await $('#teamReview').click();
  await $('#cycleSource').selectOption(source);
  await $('#cycle').getByText('转为人工复盘').click();
  await $('#cycleManual').fill('已核对三份交付，验收结果另行确认。');
  await $('#cycle').getByText('保存人工复盘').click();
  await $('#cycleNext').waitFor();
  assert.equal(await count('plan'), 0);
  const reviewed = await state();
  assert.match(reviewed[long].advice.summary, /三份交付/);
  const follow = '补充退款的跨月验收与边界用例';
  await $('#cycleNext').fill(follow);
  await $('#cycle').getByText('确认加入下一里程碑').click();
  await p.waitForFunction((k) => values[k].steps.length === 2, long);
  const advanced = await state();
  assert.equal(advanced[plan].links.length, 1);
  const openReport = async (data) => {
    await mount(data, read('panels/inbox.html'));
    await getPage().evaluate((x) => (window.live = x), live);
    await $('#showReport').click();
    await $('#health h2').waitFor();
    await $('[data-report=archive]').click();
    await $('#reportBody').getByText(/交付归档/).first().waitFor();
  };
  const lostTeam = structuredClone(reviewed);
  delete lostTeam['flow.team.v1:' + source];
  await openReport(lostTeam);
  assert.match(await $('#evidence').innerText(), /团队回执缺失/);
  assert.equal(await $('#reportBody').getByText('确认归档').count(), 0);
  await openReport(advanced);
  assert.doesNotMatch(await $('#health').innerText(), /100%/);
  assert.match(await $('#health').innerText(), /阶段 2 未关联/);
  assert.equal(await $('#reportBody').getByText('确认归档').count(), 0);
  assert.equal(await $('[data-count=risk] strong').textContent(), '1');
  assert.match(await $('.leadQueue summary').innerText(), /跟进 · 1 项/);
  await shot('stage-gap');
  await openReport(reviewed);
  await getPage().evaluate((d) => Object.assign(values, d), advanced);
  await $('#reportBody').getByText('确认归档', { exact: true }).click();
  await notice(/交付已变化/);
  assert.equal((await state())[archive], undefined);
  const openEditor = async () => {
    await mount(advanced, read('panels/roadmap.html'));
    await getPage().evaluate((x) => (window.live = x), live);
    await $('#projectTab').click();
    await $('#projectRows').getByText(/阶段 2 未关联/).waitFor();
    await $('#editProject').click();
    await $('#projectDraft').getByText('关联阶段 2', { exact: true }).click();
    assert.equal(await $('#projectDraft article').count(), 2);
    assert.ok(await $('#projectDraft input').isChecked());
    assert.equal(await count('bots-set'), 0);
  };
  await openEditor();
  await checkSize(310);
  await getPage().evaluate((k) => (values[k].steps.pop()), long);
  await $('#saveProject').click();
  await $('#projectStatus').filter({ hasText: /变化/ }).waitFor();
  assert.equal(await count('bots-set'), 0);
  await openEditor();
  await $('#projectDraft article').last().locator('details').last().locator('summary').click();
  await $('#projectDraft').evaluate((x) => x.scrollIntoView());
  await shot('stage-link');
  await $('#saveProject').click();
  await $('#projectRows').getByText('待派发', { exact: true }).waitFor();
  const linked = await state();
  assert.equal(linked[plan].links[1].id, advanced[long].steps[1].id);
  assert.deepEqual(linked[plan].links[1].deps, [1]);
  assert.deepEqual(linked[q], advanced[q]);
  assert.equal(await count('flow-start'), 0);
  await openReport(linked);
  assert.match(await $('#health').innerText(), /50%/);
  assert.equal(await $('#reportBody').getByText('确认归档').count(), 0);
  await mount(reviewed, read('panels/inbox.html'));
  p = getPage();
  await p.evaluate((x) => (window.live = x), live);
  await $('#showReport').click();
  await $('#health').filter({ hasText: '100%' }).waitFor();
  await $('[data-report=archive]').click();
  await $('#reportBody').getByText('确认归档', { exact: true }).click();
  await notice(/归档已更新/);
  const finished = await state();
  assert.equal(finished[archive].items.length, 1);
  assert.equal(finished[archive].items[0].rows[0].batch, 'new-run');
  assert.doesNotMatch(JSON.stringify(finished[archive]), /公开交付|worker0/);
  await $('#reportBody summary').first().click();
  await shot('kickoff-archive');
  await mount(finished);
  await click('#startProject');
  await notice(/已有项目计划/);
  assert.equal(await count('bots-set'), 0);
  for (const id of ['product', 'review', 'content']) {
    p = await open({}, id);
    await next();
    await review();
    await save();
    await notice(/已载入首阶段/);
    const d = await state();
    assert.equal(d[store][0].id, 'agent-flow/start-' + id);
    assert.equal(await count('flow-start'), 0);
    if (id === 'content') assert.ok(d[project].every((b) => b.tools === 'none'));
  }
  p = await open({ [project]: saved[project], [store]: saved[store] });
  await next();
  await $('#startRoster').selectOption('0');
  await review();
  await save();
  await notice(/已载入首阶段/);
  const reused = await state();
  assert.deepEqual(reused[project], saved[project]);
  assert.deepEqual(reused[store], saved[store]);
  await mount(saved);
  await click('#startProject');
  await notice(/已载入首阶段/);
  assert.equal(await count('bots-set'), 0);
  assert.ok(await $('#review').isVisible());
  await getPage().evaluate((k) => (values[k].objective = '另一窗口修改'), plan);
  await click('#launch');
  await notice(/项目计划已变化/);
  assert.equal(await count('bot-open'), 0);
  assert.equal(await count('flow-start'), 0);
  await mount(saved);
  await click('#startProject');
  await getPage().evaluate(() => (window.concurrentTeam = true));
  await click('#launch');
  await notice(/勿重复启动/);
  assert.equal(await count('flow-start'), 1);
  assert.deepEqual((await state())['flow.team.v1:' + source], { batch: 'elsewhere' });
  const direct = async (data) => {
    await mount(data);
    await $('#templates').selectOption(saved[store][0].id);
    await click('#apply');
    await click('[data-tab=execute]');
    await $('#scope').selectOption(source);
    await idle();
    await click('#preview');
  };
  await direct(saved);
  assert.ok(await $('#review').isVisible());
  assert.ok(await $('#team').isDisabled());
  assert.equal(await $('#team').inputValue(), saved[q].items[0].starter.team);
  await getPage().evaluate((k) => (values[k].links = []), plan);
  await click('#launch');
  await notice(/项目计划已变化/);
  assert.equal(await count('bot-open'), 0);
  const missing = structuredClone(saved);
  delete missing[long];
  await direct(missing);
  await notice(/跟踪记录已变化/);
  assert.equal(await count('flow-start'), 0);
  const moved = structuredClone(saved);
  moved[project][0].teams[0].members.reverse();
  await direct(moved);
  await notice(/名单已变化/);
  assert.ok(await $('#review').isHidden());
  assert.equal(await count('bot-open'), 0);
  await click('[data-tab=events]');
  await click('#startEvents');
  await $('#suggestions').getByText(/名单或步骤已变化/).waitFor();
  assert.equal(await $('#suggestions button').count(), 0);
  await mount(moved);
  await click('#startProject');
  await notice(/名单已变化/);
  assert.equal(await count('flow-start'), 0);
  for (const prefix of [project, store, 'flow.goals.v1:', 'flow.long.v1:', plan]) {
    p = await open();
    await next();
    await review();
    await p.evaluate((k) => (window.loseStartup = k), prefix);
    await save();
    await notice(/回执中断/);
    const partial = await state();
    assert.ok(partial[key]);
    assert.equal(await count('flow-start'), 0);
    await mount(partial);
    await click('#startProject');
    assert.equal(await count('bots-set'), 0);
    await press('继续保存并核对');
    await notice(/已载入首阶段/);
    const result = await state();
    assert.equal(result[project].length, 3);
    assert.equal(result[store].length, 1);
    assert.equal(result[project][0].teams.length, 1);
    assert.equal(result['flow.goals.v1:' + result[plan].links[0].source].items.length, 1);
    assert.equal(result[key], null);
  }
  p = await open();
  await next();
  await review();
  await p.evaluate((k) => (window.loseStartup = 'flow.long.v1:'));
  await save();
  await notice(/中断/);
  const interrupted = await state();
  interrupted[project][0].name = '外部编辑';
  await mount(interrupted);
  await click('#startProject');
  assert.equal(await $('#kickoff').getByText('继续保存并核对').count(), 0);
  await press('放弃继续保存');
  assert.equal(await count('bots-set'), 0);
  await press('确认清除启动标记');
  assert.equal((await state())[key], null);
  assert.deepEqual((await state())[project], interrupted[project]);
  p = await open();
  await next();
  await review();
  await p.evaluate((k) => (values[k] = { objective: '其他窗口的计划' }), plan);
  await save();
  await notice(/已有项目计划/);
  assert.equal(await count('bots-set'), 0);
  p = await open();
  await next();
  await review();
  await p.evaluate(() => (window.hold = 'bots-get'));
  await $('#kickoff').getByText('确认保存并预览').click();
  await p.waitForFunction(() => !!window.release);
  await p.evaluate(() => {
    window.hold = null;
    change('other');
    release();
  });
  await idle();
  assert.equal(await count('bots-set'), 0);
  assert.doesNotMatch(await $('body').textContent(), /一万元整/);
  console.log(
    'Project startup: four recipes, existing team, receipt recovery, conflict, isolation and delivery-review-archive passed',
  );
};
