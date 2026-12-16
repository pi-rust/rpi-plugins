const assert = require('node:assert/strict');
module.exports = async ({
  getPage,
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
  queue,
  values,
  team,
  a,
  b,
  facts,
  read,
}) => {
  const data = structuredClone(values),
    bots = data[project],
    other = '6'.repeat(32),
    dev = '7'.repeat(32),
    test = '8'.repeat(32),
    mail = project.replace('bots.v1', 'mail.v1');
  const ability = (role) => ({ role, tags: [], skills: [], thinking: '', scope: 'project' });
  bots[0].ability = ability('开发工程师');
  bots[1].ability = ability('测试工程师');
  bots.push(
    { name: '实现替补', key: dev, tools: 'read', ability: bots[0].ability },
    { name: '验收替补', key: test, tools: 'none', ability: bots[1].ability },
  );
  bots[0].teams.push({ members: [dev, test], id: other, name: '备援组' });
  data['flow.team.v1:' + source] = { batch: 'working', team, members: [a, b] };
  data[queue].items = [
    { id: '1'.repeat(32), text: '修复退款规则' },
    { id: '2'.repeat(32), text: '修复优惠券过期时间', rank: 2 },
  ];
  await mount(data);
  const page = getPage();
  const scan = async (n = '1') => {
    await select('rounds', n);
    await click('#startEvents');
    await $('#eventState')
      .filter({ hasText: n === '1' ? /已结束/ : /还可检查/ })
      .waitFor();
  };
  await page.evaluate(
    () =>
      (window.live = {
        id: 'working',
        workers: [
          { state: 'running', role: '交付负责人' },
          { state: 'approval', role: '独立评审' },
        ],
      }),
  );
  await tab('events');
  await select('scope', source);
  await page.evaluate(() => (window.hold = 'flow-state'));
  await click('#startEvents');
  await page.waitForFunction(() => !!window.release);
  await click('#stopEvents');
  await page.evaluate(() => {
    window.hold = null;
    release();
  });
  await page.clock.fastForward(16000);
  assert.equal(await $('#suggestions').textContent(), '');
  await scan();
  const top = $('#suggestions article').first();
  assert.match(await top.innerText(), /优惠券/);
  assert.match(await top.innerText(), /备援组/);
  assert.match(await top.innerText(), /负载未知/);
  await page.evaluate(() => live.workers.forEach((w) => (w.state = 'done')));
  await top.getByText('载入并核对').click();
  await notice(/负载已变化/);
  assert.ok(await $('#events').isVisible());
  const answer = {
    summary: '退款实现已交付',
    gap: '遗漏跨月场景',
    next: '补齐跨月回归用例并附测试结果',
    fact: '退款金额按原支付单逐项核对',
  };
  const q = structuredClone(values);
  q[queue].items[0].batch = 'release-1';
  Object.assign(q[facts].items[0], {
    kind: '项目约定',
    id: '9'.repeat(32),
    origin: 'OptChat · 已审核摘录',
    time: Date.now(),
    tags: [],
  });
  const batch = {
    id: 'release-1',
    goal: q[queue].items[0].text,
    workers: [
      {
        role: '实现',
        state: 'done',
        attempt: 1,
        session: 'secret-worker',
        deliveryReport: '已实现整数分校验，跨月未验证',
        text: '私有答复',
        deps: [],
      },
      {
        role: '测试',
        state: 'done',
        attempt: 2,
        session: 's2',
        text: '已覆盖零金额与部分退款。',
        deps: [1],
      },
    ],
  };
  await mount(q);
  const p = getPage();
  await p.evaluate(({ batch, answer }) => Object.assign(window, { live: batch, answer }), {
    batch,
    answer,
  });
  const run = async () => {
    await tab('events');
    await select('scope', source);
    await scan();
  };
  const ask = () => $('#outcome').getByText('单次 AI 复盘', { exact: true }).click();
  const start = () => $('#outcome').getByText('起草下游任务', { exact: true }).click();
  const hold = async () => {
    await p.evaluate(() => {
      window.hold = 'plan';
      window.release = null;
    });
    await ask();
    await p.waitForFunction(() => !!window.release);
  };
  const release = () =>
    p.evaluate(() => {
      window.hold = null;
      release();
      window.release = null;
    });
  const state = (re) => $('#eventState').filter({ hasText: re }).waitFor();
  await run();
  assert.match(await $('#outcome').innerText(), /含待核对项/);
  assert.equal(await count('plan'), 0);
  await start();
  await $('#followup').waitFor();
  assert.match(await $('#handoffText').inputValue(), /验收证据/);
  await click('#dropHandoff');
  assert.equal(await count('bots-set'), 0);
  await hold();
  await click('#stopEvents');
  await release();
  await p.clock.fastForward(16000);
  assert.doesNotMatch(await $('#outcome').innerText(), /遗漏跨月场景/);
  assert.equal(await count('plan'), 1);
  assert.ok(await $('#outcome').getByText('本次复盘已申请', { exact: true }).isDisabled());
  await scan();
  await hold();
  await p.evaluate(() => live.workers[0].attempt++);
  await release();
  await state(/复盘结束/);
  assert.match(await $('#reviewState').innerText(), /已变化/);
  await scan();
  await p.evaluate(() => (window.answer.extra = 'run'));
  await ask();
  await state(/复盘结束/);
  assert.match(await $('#reviewState').innerText(), /格式异常/);
  assert.equal(await count('bots-set'), 0);
  await p.evaluate(() => delete answer.extra);
  await scan('3');
  await ask();
  await state(/复盘结束/);
  await $('#outcome').getByText(answer.gap).waitFor();
  const args = await p.evaluate(() => calls.filter((c) => c.action === 'plan').at(-1).args);
  assert.deepEqual(Object.keys(args).sort(), ['model', 'prompt']);
  assert.ok(Buffer.byteLength(args.prompt) <= 4096);
  assert.match(args.prompt, /金额以分/);
  assert.match(args.prompt, /整数分校验/);
  assert.doesNotMatch(args.prompt, /secret-worker|个人记忆|私有答复/);
  const readCount = await count('bots-get');
  await p.clock.fastForward(46000);
  assert.equal(await count('bots-get'), readCount);
  assert.equal(await count('plan'), 4);
  await p.setViewportSize({ width: 310, height: 800 });
  await $('#outcome .gate').evaluate((el) => el.scrollIntoView());
  assert.ok(await $('body').evaluate((el) => el.scrollWidth <= innerWidth));
  await shot('lead-review');
  await $('#outcome').getByText('编辑复盘知识').click();
  await $('#candidate').waitFor();
  assert.equal(await $('#excerpt').inputValue(), answer.fact);
  await p.evaluate((k) => (values[k].items[0].state = 'expired'), facts);
  await click('#submitFact');
  await notice(/知识已变/);
  assert.equal(await count('bots-set'), 0);
  await p.evaluate((k) => (values[k].items[0].state = 'active'), facts);
  await click('#submitFact');
  await notice(/等待人工审核/);
  const pending = await p.evaluate((k) => values[k].items[0], facts);
  assert.equal(pending.state, 'pending');
  assert.equal(pending.text, answer.fact);
  await start();
  await $('#followup').waitFor();
  assert.equal(await $('#handoffText').inputValue(), answer.next);
  assert.equal(await $('#recipient').inputValue(), '');
  await select('recipient', b + ':none');
  await $('#followup').evaluate((el) => el.scrollIntoView());
  await shot('lead-handoff');
  await p.evaluate((k) => (values[k] = { project: workspace.project.id, items: [] }), mail);
  await click('#saveHandoff');
  await notice(/其他窗口/);
  assert.ok(await $('#followup').isVisible());
  await p.evaluate((k) => delete values[k], mail);
  await click('#saveHandoff');
  await notice(/等待接收/);
  const record = await p.evaluate((k) => values[k].items[0], mail);
  assert.equal(record.text, answer.next);
  assert.equal(record.to[0].key, b);
  assert.equal(record.batch, batch.id);
  assert.equal(record.goal, q[queue].items[0].id);
  assert.equal(await p.evaluate((k) => values[k], 'flow.goals.v1:' + b + ':none'), undefined);
  await start();
  await select('recipient', b + ':none');
  await click('#saveHandoff');
  await notice(/已有本批交接/);
  await click('#dropHandoff');
  await p.evaluate(() => (live.workers[0].deliveryReport = ''));
  await p.evaluate(() => (live.workers[0].text = ''));
  await scan();
  assert.match(await $('#outcome').innerText(), /缺少交付报告/);
  assert.equal(await $('#outcome').getByText('单次 AI 复盘').count(), 0);
  await p.evaluate(() => (live.workers[0].state = 'unknown'));
  await scan();
  assert.match(await $('#outcome').innerText(), /需人工处理/);
  await p.evaluate(() => {
    live.workers[0].state = 'failed';
    live.workers[0].text = 'timeout';
    live.workers[1].state = 'blocked';
  });
  await scan();
  assert.match(await $('#outcome').innerText(), /人工核对后可重试/);
  assert.match(await $('#outcome').innerText(), /依赖阻塞/);
  await p.evaluate(() => {
    live.workers[0].state = 'done';
    live.workers[0].pending = true;
  });
  await scan();
  assert.match(await $('#outcome').innerText(), /等待回执/);
  assert.match(await $('#outcome').innerText(), /前置步骤 #1/);
  await p.evaluate((batch) => (window.live = { ...batch, goal: '另一个目标' }), batch);
  await scan();
  assert.match(await $('#outcome').innerText(), /不一致/);
  await p.evaluate((batch) => (window.live = { ...batch, coordinator: { busy: true } }), batch);
  await scan();
  assert.match(await $('#outcome').innerText(), /尚未结束/);
  for (const action of ['flow-start', 'bot-open', 'watch-notify', 'flow-control'])
    assert.equal(await count(action), 0);
  const saved = await p.evaluate(() => values);
  await p.evaluate((batch) => (window.live = batch), batch);
  await scan();
  await hold();
  await p.evaluate(() => {
    change('other');
    release();
  });
  await $('#editor').waitFor();
  assert.equal(await $('#outcome').textContent(), '');
  assert.equal(await $('#handoffText').inputValue(), '');
  await mount(saved, read('panels/inbox.html'));
  await $('#mailBot').selectOption(b);
  await $('#mailList').getByText(answer.next).waitFor();
  await $('#mailList').getByText('加入我的队列').click();
  await notice(/已加入接收队列/);
  assert.deepEqual(await getPage().evaluate((k) => values[k].items, 'flow.goals.v1:' + b + ':none'), [
    { id: record.to[0].id, text: answer.next },
  ]);
  assert.equal(await count('flow-start'), 0);
  console.log(
    'Load-aware lead, manual takeover, bounded review, stale knowledge, verified handoff and recipient queue passed',
  );
};
