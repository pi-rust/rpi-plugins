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
  facts,
}) => {
  const long = 'flow.long.v1:' + source,
    receipt = 'flow.team.v1:' + source,
    fixture = structuredClone(values),
    html = read('panels/knowledge.html'),
    item = fixture[queue].items[0],
    route = { id: 'agent-flow/verify', version: 1, title: '实现与验收' };
  item.batch = 'batch-1';
  delete item.refs;
  delete item.due;
  const answer = {
    summary: '已验证满减条件，仍需核对退款。',
    tasks: [{ role: '独立评审', task: '补充跨月退款用例，核对分摊结果' }],
  };
  const live = {
    goal: item.text,
    id: item.batch,
    workers: fixture[project].map((bot, i) => ({
      role: bot.name,
      attempt: 1,
      state: 'done',
      deps: i ? [1] : [],
      session: 'private-session-' + i,
      deliveryReport: '公开证据 ' + i,
      text: 'fallback-private',
    })),
  };
  fixture[project].forEach(
    (bot, i) =>
      (bot.ability = {
        role: i ? '测试工程师' : '开发工程师',
        tags: [i ? '退款验收' : '订单计算'],
        skills: [],
        scope: 'project',
        thinking: '',
      }),
  );
  fixture[receipt] = { batch: item.batch, team, members: [a, b] };
  fixture[long] = {
    project,
    source,
    objective: '完成结算项目，覆盖跨月退款',
    calls: 0,
    steps: [{ id: item.id, text: item.text }],
    roadmap: [{ text: '独立复核跨月场景', route }],
  };
  fixture[facts] = {
    project,
    items: ['active', 'pending', 'expired', 'active'].map((state, i) => ({
      id: String(i + 1).repeat(32),
      rev: String(i + 3).repeat(32),
      kind: '项目约定',
      tags: ['退款'],
      time: 12345,
      origin: 'OptChat · 仅本地来源',
      text: ['分摊金额按分取整。', '未经审核', '过期知识', '未勾选的条目'][i],
      state,
    })),
  };
  const idle = () => $('#cycle[aria-busy=false]').waitFor(),
    press = async (title) => {
      await $('#cycle').getByRole('button', { name: title, exact: true }).click();
      await idle();
    },
    record = (k) => getPage().evaluate((k) => values[k], k),
    tick = async () => {
      await getPage().clock.fastForward(15500);
      await idle();
    },
    notes = (re) => $('#cycleState').filter({ hasText: re }).waitFor(),
    start = () => press('授权检查与复盘'),
    open = async (batch = live, data = fixture) => {
      await mount(data, html);
      const p = getPage();
      await p.evaluate(({ batch, answer }) => Object.assign(window, { live: batch, answer }), {
        batch,
        answer,
      });
      await $('#teamReview').click();
      await idle();
      assert.equal(await count('flow-state'), 0);
      await $('#cycleSource').selectOption(source);
      await idle();
      return p;
    },
    choose = async () => {
      await $('#cycleTeam').selectOption(team);
      await $('#cycleActions details summary').click();
      assert.equal(await $('#cycleFacts input').count(), 2);
      await $('#cycleFacts input').first().check();
    };
  const running = structuredClone(live);
  running.workers[1].state = 'running';
  let p = await open(running);
  await choose();
  await $('#cycleRounds').selectOption('2');
  await p.setViewportSize({ width: 870, height: 980 });
  await shot('cycle-setup');
  await start();
  assert.match(await $('#cycleBalance').innerText(), /剩余 2 轮 · 5 次/);
  assert.equal(await count('plan'), 0);
  await p.evaluate(() => (live.workers[1].state = 'blocked'));
  await tick();
  assert.match(await $('#feedback').innerText(), /依赖阻塞/);
  assert.ok(await $('#cycleBudget').isHidden());
  assert.equal(await count('plan'), 0);
  await p.setViewportSize({ width: 310, height: 800 });
  await $('body').evaluate(() => scrollTo(0, 0));
  await shot('cycle-blocked');
  assert.ok(await $('body').evaluate((el) => el.scrollWidth <= innerWidth));
  await p.evaluate(() => (live.workers[1].state = 'running'));
  await press('核对进度');
  await start();
  await p.evaluate(() => (live.workers[1].state = 'done'));
  await tick();
  await $('#cycleNext').waitFor();
  assert.equal(await count('plan'), 1);
  assert.equal((await record(long)).calls, 1);
  const req = await p.evaluate(() => calls.find((x) => x.action === 'plan').args);
  assert.deepEqual(Object.keys(req).sort(), ['model', 'prompt']);
  assert.deepEqual(req.model, fixture[project][0].model);
  assert.ok(Buffer.byteLength(req.prompt) <= 4096);
  for (const t of [
    '分摊金额按分取整',
    '公开证据 1',
    '退款验收',
    '测试工程师',
    '独立复核跨月场景',
    '完成结算项目',
  ])
    assert.ok(req.prompt.includes(t), t);
  assert.doesNotMatch(req.prompt, /个人记忆|未经审核|过期知识|未勾选|private|仅本地来源|Bot 职责/);
  assert.doesNotMatch(
    JSON.stringify(await record(long)),
    /分摊金额按分取整|private|公开证据|remaining|grant|退款验收/,
  );
  assert.match(await $('#cycleActions').innerText(), /可核对 独立评审/);
  const readCount = await count('flow-state');
  await tick();
  assert.equal(await count('flow-state'), readCount);
  await $('#cycleNext').fill('跨月退款验收');
  await require('./theme.cjs')(p, $, () => shot('cycle-next'));
  assert.equal(await $('#cycleNext').inputValue(), '跨月退款验收');
  await press('确认加入下一里程碑');
  const q = await record(queue);
  assert.equal(q.items.length, 2);
  assert.deepEqual(q.items[1].route, route);
  assert.equal(q.items[1].refs, undefined);
  assert.equal((await record(long)).steps.length, 2);
  await p.evaluate((q) => {
    const step = values[q].items[1];
    step.batch = 'batch-2';
    live.id = step.batch;
    live.goal = step.text;
    window.answer = { summary: '通过退款验收', tasks: [] };
  }, queue);
  await tick();
  assert.equal(await count('plan'), 2);
  assert.ok(await $('#cycleBudget').isHidden());
  assert.match(await $('#cycleActions').innerText(), /通过退款验收/);
  const second = await p.evaluate(() => calls.filter((c) => c.action === 'plan')[1].args.prompt);
  assert.match(second, /已验证满减条件/);
  await tick();
  assert.equal(await count('plan'), 2);
  for (const k of ['flow-start', 'flow-control', 'draft', 'trace', 'watch-notify'])
    assert.equal(await count(k), 0);
  const saved = await p.evaluate(() => values);
  await open(await p.evaluate(() => live), saved);
  assert.ok(await $('#cycleBudget').isHidden());
  assert.equal(await count('plan'), 0);
  p = await open(running);
  await $('#cycleChecks').selectOption('3');
  await start();
  await tick();
  await tick();
  await notes(/预算已用完/);
  const n = await count('flow-state');
  await tick();
  assert.equal(await count('flow-state'), n);
  await start();
  await press('暂停并接管');
  await notes(/已暂停/);
  await tick();
  assert.equal(await count('plan'), 0);
  await start();
  await p
    .frameLocator('iframe')
    .locator('body')
    .evaluate(() => {
      Object.defineProperty(document, 'hidden', { configurable: true, value: true });
      document.dispatchEvent(new Event('visibilitychange'));
    });
  await notes(/页面已离开/);
  assert.ok(await $('#cycleBudget').isHidden());
  p = await open();
  await press('转为人工复盘');
  await $('#cycleManual').fill('已核对交付记录，需要进一步验收。');
  assert.ok(await $('#cycleBack').isDisabled());
  await press('保存人工复盘');
  await $('#cycleNext').waitFor();
  assert.equal((await record(long)).calls, 0);
  assert.equal(await count('plan'), 0);
  await $('#cycleNext').fill('人工下一阶段');
  await p.evaluate(() => live.workers[0].attempt++);
  await press('确认加入下一里程碑');
  await notes(/已变化/);
  assert.equal((await record(queue)).items.length, 1);
  assert.equal(await $('#cycleNext').inputValue(), '人工下一阶段');
  p = await open();
  await choose();
  await p.evaluate((k) => (values[k].items[0].state = 'expired'), facts);
  await start();
  await notes(/知识库已变化/);
  assert.equal(await count('plan'), 0);
  p = await open();
  await choose();
  await start();
  await p.evaluate((k) => (values[k].items[0].state = 'expired'), facts);
  await press('确认加入下一里程碑');
  await notes(/已变化/);
  assert.equal((await record(queue)).items.length, 1);
  // Advice produced here is also consumable by the existing milestone editor.
  const snapshot = await p.evaluate(() => values);
  for (const stale of ['facts', 'receipt', 'valid']) {
    const data = structuredClone(snapshot);
    if (stale !== 'facts') data[facts].items[0].state = 'active';
    if (stale === 'receipt') data[receipt].members.reverse();
    await mount(data, read('panels/roadmap.html'));
    p = getPage();
    await p.evaluate((x) => (window.live = x), live);
    await $('#longSource').selectOption(source);
    await $('#nextStep').waitFor();
    await $('#longBody').getByText('确认加入下一里程碑', { exact: true }).click();
    await $('#longState')
      .filter({ hasText: stale === 'valid' ? /已加入/ : /依据已变化/ })
      .waitFor();
    assert.equal((await record(queue)).items.length, stale === 'valid' ? 2 : 1);
  }
  p = await open();
  await p.evaluate(() => (window.answer = { summary: '不应执行', tasks: [], run: true }));
  await start();
  assert.equal((await record(long)).advice, undefined);
  await notes(/暂停/);
  assert.ok(await $('#cycleBudget').isHidden());
  p = await open();
  await p.evaluate(() => (window.unlinked = true));
  await press('核对进度');
  assert.equal(await count('bot-open'), 0);
  await press('关联来源对话');
  assert.equal(await count('bot-open'), 1);
  p = await open();
  await start();
  await press('弃用建议并暂停');
  await press('确认弃用建议并暂停');
  assert.equal((await record(long)).advice, null);
  p = await open();
  await p.evaluate((k) => values[k].members.reverse(), receipt);
  await start();
  await notes(/回执/);
  assert.equal(await count('plan'), 0);
  p = await open();
  await p.evaluate(() => (live.integration = { verification: { status: 'failed' } }));
  await start();
  await notes(/验收/);
  assert.equal(await count('plan'), 0);
  p = await open(running);
  await start();
  await p.evaluate(() =>
    Object.assign(live.workers[1], { state: 'done', attempt: 2, session: 'new-session' }),
  );
  await tick();
  await notes(/Worker 分工/);
  assert.equal(await count('plan'), 0);
  p = await open();
  await p.evaluate(() => (window.loseFirst = true));
  await start();
  await press('确认加入下一里程碑');
  const pending = await record(long);
  assert.ok(pending.intent);
  assert.equal((await record(queue)).items.at(-1).id, pending.intent.id);
  assert.ok(await $('#cycleBack').isEnabled());
  assert.equal(await $('#cycleNext').count(), 0);
  await $('#cycleBack').click();
  assert.ok(await $('#browse').isVisible());
  for (const reason of ['pause', 'fact', 'worker', 'project']) {
    p = await open();
    await choose();
    await p.evaluate(() => (window.hold = 'plan'));
    await $('#cycle').getByText('授权检查与复盘').click();
    await p.waitForFunction(() => !!window.release);
    assert.ok((await record(long)).flight);
    if (reason === 'pause') await $('#cycleStop').click();
    await p.evaluate(
      ({ facts, reason }) => {
        if (reason === 'fact') values[facts].items[0].state = 'expired';
        if (reason === 'worker') live.workers[0].session = 'new-session';
        if (reason === 'project') change('another');
        release();
      },
      { facts, reason },
    );
    if (reason === 'project') {
      await $('#cycle').waitFor({ state: 'hidden' });
      assert.equal(await $('#feedback').textContent(), '');
    } else await idle();
    assert.equal((await record(long)).advice, undefined);
    assert.equal(await count('plan'), 1);
    assert.equal((await record(queue)).items.length, 1);
  }
  console.log(
    'Team cycle: bounded checks, two reviews, approved excerpts, stale evidence, pause, remount, manual takeover and project isolation passed',
  );
};
