const assert = require('node:assert/strict'),
  path = require('node:path');
module.exports = async ({
  browser,
  bridge,
  setup,
  values,
  live,
  topic,
  a,
  b,
  d,
  from,
  now,
  project,
  mail,
  read,
  errors,
}) => {
  let page;
  const $ = (q) => page.frameLocator('iframe').locator(q),
    click = (q) => $(q).click(),
    idle = () => $('#board[aria-busy=false]').waitFor();
  const key = project.replace('bots.v1', 'center.v1'),
    record = (k) => page.evaluate((k) => values[k], k);
  const shot = async (name) => {
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') });
  };
  const calls = async () =>
    page.evaluate(() =>
      calls.filter((c) =>
        ['plan', 'bot-open', 'flow-start', 'flow-open', 'flow-control', 'watch-notify', 'draft'].includes(
          c.action,
        ),
      ),
    );
  const state = structuredClone(values),
    list = state[from].items;
  list.unshift({ id: '5'.repeat(32), text: '另一待办' });
  list[2].route = { id: 'agent-flow/verify', version: 1, title: '实现与验收' };
  state[project.replace('bots.v1', 'facts.v1')] = {
    project,
    items: [
      {
        id: '7'.repeat(32),
        rev: '6'.repeat(32),
        kind: '项目约定',
        state: 'active',
        time: now,
        tags: [],
        text: '按分结算。',
        origin: '人工审核',
      },
    ],
  };
  state[project][1].ability = { role: '测试工程师', tags: ['回归', '边界'] };
  const runs = structuredClone(live);
  runs[topic].workers.push(
    { role: '发布', state: 'failed', deps: [1], text: '缺少交付说明', attempt: 1 },
    { role: '复核', state: 'blocked', deps: [3], attempt: 1 },
    { role: '协调', state: 'question', text: '如何验收？', deps: [], attempt: 1, session: 'worker5' },
  );
  async function mount(name, initial, offset = 0) {
    const values = initial || (await page.evaluate(() => values));
    if (page) await page.close();
    page = await browser.newPage({
      viewport: { width: 412, height: 964 },
      deviceScaleFactor: 2,
      timezoneId: 'Asia/Shanghai',
    });
    page.setDefaultTimeout(4800);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.install({ time: new Date(Math.max(now, values[key]?.at || 0) + offset) });
    await page.setContent(
      '<style>body{margin:0}iframe{width:100%;height:100vh;border:none}</style><body></body>',
    );
    await page.addScriptTag({ content: bridge });
    await page.evaluate(setup, {
      html: read('panels/' + name + '.html'),
      values,
      live: runs,
      topic,
      a,
      d,
      now,
    });
    await $(
      {
        board: '#board[aria-busy=false]',
        workflow: '#studio',
        knowledge: '#page',
        inbox: '#mail',
        roadmap: '#planPage',
      }[name],
    ).waitFor();
    assert.deepEqual(await calls(), []);
  }
  async function board(initial) {
    await mount('board', initial);
    await click('[data-view=center]');
  }
  const select = (key) => click(`[data-section=${key}]`);
  const card = (text) => $('#center article').filter({ hasText: text });
  const locate = async (text) => {
    await card(text).getByText('定位此目标').click();
    await idle();
  };
  await board(state);
  await require('./home.cjs')({page,$,click,idle,shot,topic,project,from,b,a,mail,now,calls});
  await board(state);
  await require('./audit.cjs')({page,$,click,idle,topic,project,from});
  await board(state);
  await require('./schedule.cjs')({page,$,click,shot,idle,calls,topic,project,from,now,b});
  await board(state);
  await require('./routes.cjs')({page,$,click,shot,idle,calls,topic,project,b});
  await board(state);
  await require('./hub.cjs')({page,$,click,idle,shot,calls,project,from,topic,b,mail});
  await board(state);
  await require('./workspace.cjs')({ page, $, click, idle, shot, calls, topic, project, b, from });
  await board(state);
  for (const kind of ['approval', 'failed', 'question', 'blocked'])
    assert.equal(await $(`[data-kind=${kind}]`).count(), 1);
  assert.equal(await $('[data-kind=mail]').count(), 2);
  assert.match(await $('[data-kind=blocked]').innerText(), /前置 #3 失败/);
  assert.doesNotMatch(await $('#board').textContent(), /private-worker|私有提示/);
  await shot('team-center');
  await click('[data-priority=approval]');
  assert.equal(await $('#center article').count(), 1);
  await click('[data-priority=problem]');
  assert.equal(await $('#center article').count(), 2);
  await click('[data-priority=problem]');
  assert.equal(await $('#center article').count(), 7);
  await select('work');
  assert.equal(await $('#center article').count(), 1);
  assert.match(await $('#center article').innerText(), /未归属 Worker/);
  await select('members');
  assert.equal(await $('[data-kind=member]').count(), 4);
  assert.match(await card('当前分工 1').first().innerText(), /发布小组/);
  assert.match(
    await $('[data-kind=member]').filter({ hasText: '测试工程师' }).locator('.presence').innerText(),
    /待审批/,
  );
  await require('./theme.cjs')(page, $, () => shot('team-members'));
  await click('#filtersToggle');
  await $('#person').selectOption(b);
  assert.equal(await $('[data-kind=member]').count(), 1);
  await select('action');
  assert.equal(await $('[data-kind=approval]').count(), 1);
  assert.equal(await $('[data-kind=failed],[data-kind=blocked],[data-kind=question]').count(), 0);
  assert.equal(await $('[data-kind=mail]').count(), 1);
  await click('#filtersToggle');
  assert.match(await $('#filterChips').innerText(), /测试设计/);
  await shot('center-filter');
  await click('#filterChips button');
  await $('#query').fill('测试设计');
  assert.equal(await $('[data-kind=approval]').count(), 1);
  assert.equal(await $('[data-kind=failed],[data-kind=question]').count(), 0);
  await $('#query').fill('满减边界');
  assert.equal(await $('[data-kind=failed]').count(), 1);
  await click('#reset');
  await select('goals');
  await page.setViewportSize({ width: 310, height: 720 });
  assert.ok(await $('body').evaluate((e) => e.scrollWidth <= e.clientWidth));
  assert.equal(await page.evaluate(() => calls.filter((c) => c.action === 'bots-set').length), 0);
  await page.evaluate(() => (window.rejectWrite = true));
  await locate('核对退款规则');
  assert.equal(await record(key), undefined);
  await page.evaluate(() => (window.rejectWrite = false));
  await locate('核对退款规则');
  const pointer = await record(key);
  assert.equal(pointer.id, '3'.repeat(32));
  assert.equal(pointer.source, topic);
  assert.doesNotMatch(JSON.stringify(pointer), /退款|worker|发布小组|结算模块|订单|私有/);
  const active = await page.evaluate(() => values);
  await $('#pointer').waitFor();
  await click('#clearPointer');
  await $('#pointer').waitFor({ state: 'hidden' });
  assert.equal(await record(key), null);
  await mount('workflow');
  assert.ok(await $('#editor').isVisible());
  await mount('knowledge', active);
  assert.equal(await $('#target').inputValue(), topic);
  assert.equal(await $('#goal').inputValue(), pointer.id);
  await $('#entries input[type=checkbox]').first().check();
  await click('#attach');
  await $('#result')
    .filter({ hasText: /已保存/ })
    .waitFor();
  await mount('workflow');
  assert.equal(await $('#scope').inputValue(), topic);
  assert.equal(await $('#goal').inputValue(), pointer.id);
  assert.match(await $('#activeTemplate').innerText(), /实现与验收/);
  assert.match(await $('#goalText').innerText(), /已选 1 条/);
  await click('#preview');
  await $('#review').waitFor();
  assert.match(await $('#detail').innerText(), /按分结算/);
  assert.deepEqual(await calls(), []);
  await mount('roadmap');
  assert.equal(await $('#longSource').inputValue(), topic);
  assert.match(await $('#result').innerText(), /另一里程碑/);
  const noPlan = structuredClone(active);
  delete noPlan['flow.long.v1:' + topic];
  await mount('roadmap', noPlan);
  assert.equal(await $('#firstStep').inputValue(), pointer.id);
  await board(active);
  await $('#pointer').waitFor();
  await page.evaluate((k) => {
    values[k] = { ...values[k], id: '5'.repeat(32) };
  }, key);
  await click('#clearPointer');
  await idle();
  assert.equal((await record(key)).id, '5'.repeat(32));
  assert.match(await $('#result').innerText(), /其他窗口/);
  await page.clock.fastForward(121000);
  await $('#pointer').waitFor({ state: 'hidden' });
  await mount('workflow', active, 122000);
  assert.ok(await $('#editor').isVisible());
  for (const mutate of [
    (v) => (v[project][0].tools = 'edit'),
    (v) => (v[from].items[2].text = '已替换'),
    (v) => (v[from].items[2].ticket = '7'.repeat(32)),
  ]) {
    const changed = structuredClone(active);
    mutate(changed);
    await mount('workflow', changed);
    assert.ok(await $('#editor').isVisible());
    assert.match(await $('#result').innerText(), /变化/);
  }
  await board(state);
  await select('goals');
  await locate('验收满减边界');
  await mount('workflow');
  assert.match(await $('#runs article').first().innerText(), /协作中心定位/);
  await board(state);
  await $('[data-kind=mail]').filter({ hasText: '已补充边界用例' }).getByText('定位收件箱').click();
  await idle();
  const mailState = await page.evaluate(() => values);
  await mount('inbox');
  assert.equal(await $('#mailBot').inputValue(), a);
  assert.match(await $('#mailList article').first().innerText(), /协作中心定位/);
  mailState[mail].items[0].to[0].done = now;
  await mount('inbox', mailState);
  assert.match(await $('#result').innerText(), /变化/);
  await board(state);
  await click('[data-kind=approval] [data-open=task]');
  await page.evaluate((t) => live[t].workers[0].attempt++, topic);
  await $('#detailPane .hero')
    .getByText(/查看审批/)
    .click();
  await idle();
  assert.deepEqual(await calls(), []);
  await $('#detailPane .hero')
    .getByText(/查看审批/)
    .click();
  await idle();
  assert.equal((await calls())[0].args.index, 0);
  await board(state);
  await page.evaluate((t) => live[t].workers[4].attempt++, topic);
  await $('[data-kind=question]').getByText('前往答复').click();
  await idle();
  assert.deepEqual(await calls(), []);
  await $('[data-kind=question]').getByText('前往答复').click();
  await idle();
  assert.equal((await calls())[0].args.index, 4);
  await $('#query').fill('满减');
  await $('[data-kind=failed]').getByText('任务详情').click();
  await $('#detailPane').getByText('在看板查看').click();
  await $('#lanes').waitFor();
  assert.equal(await $('#goal').inputValue(), topic + '/1'.padEnd(33, '1'));
  await click('#backCenter');
  assert.equal(await $('#query').inputValue(), '满减');
  assert.equal(await $('[data-section=action]').getAttribute('aria-pressed'), 'true');
  await click('#reset');
  await select('goals');
  await getPageTick();
  async function getPageTick() {
    await page.clock.fastForward(7100);
    await idle();
    assert.equal(await $('[data-section=goals]').getAttribute('aria-pressed'), 'true');
  }
  console.log(
    'Center worker actions, assignment, cross-panel focus, expiry, revision checks and failure handling passed',
  );
};
