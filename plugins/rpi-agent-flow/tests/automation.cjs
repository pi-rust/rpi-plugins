const assert = require('node:assert/strict');
module.exports = async ({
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
}) => {
  const state = async (re) => $('#eventState').filter({ hasText: re }).waitFor();
  const scan = async () => {
    await click('#startEvents');
    await state(/已结束/);
  };
  const contains = async (id, re) => $(id).filter({ hasText: re }).waitFor();
  await page.evaluate(
    ({ project, queue, facts, a, b }) => {
      const ability = (role, tags) => ({ role, tags, skills: [], thinking: '', scope: 'project' });
      const bots = values[project];
      bots[0].ability = ability('开发工程师', ['订单', '退款']);
      bots[1].ability = ability('测试工程师', ['验收']);
      bots[0].teams.unshift({ id: '9'.repeat(32), name: '逆序团队', members: [b, a] });
      values[queue].items = [
        { id: '1'.repeat(32), text: '修复订单退款边界并补充测试', watch: 'dirty', detected: Date.now() },
        {
          id: '2'.repeat(32),
          text: '确认工作区改动是否影响支付流程',
          watch: 'change',
          detected: Date.now(),
        },
      ];
      delete values[facts];
    },
    { project, queue, facts, a, b },
  );
  await click('#reload');
  await tab('events');
  await select('scope', source);
  await state(/未开启/);
  await select('rounds', '3');
  await click('#startEvents');
  await state(/还可检查 2/);
  await contains('#suggestions', /实现与验收/);
  await contains('#suggestions', /并行审查/);
  await contains('#suggestions', /巡检 · 未提交变更/);
  assert.doesNotMatch(await $('#suggestions').innerText(), /逆序团队|个人记忆/);
  await shot('bot-events');
  await page.evaluate(
    (q) => values[q].items.push({ id: '3'.repeat(32), text: '等待确认', ticket: '4'.repeat(32) }),
    queue,
  );
  await page.clock.fastForward(15100);
  await state(/还可检查 1/);
  await contains('#suggestions', /回执待核对/);
  await page.clock.fastForward(15100);
  await state(/已结束/);
  const reads = await count('bots-get');
  await page.clock.fastForward(31000);
  assert.equal(await count('bots-get'), reads);
  await page.evaluate((q) => (values[q].items[0].text += '和验证'), queue);
  await click('#suggestions article:first-of-type button');
  await notice(/队列已变化/);
  await select('rounds', '1');
  await scan();
  await click('#suggestions article:first-of-type button');
  assert.equal(await $('#team').inputValue(), team);
  assert.equal(await $('#goal').inputValue(), '1'.repeat(32));
  assert.deepEqual(await $('#assign select').evaluateAll((els) => els.map((e) => e.value)), [
    'read',
    'none',
  ]);
  await click('#preview');
  await $('#review').waitFor();
  assert.equal(await count('bot-open'), 0);
  if (process.env.BOARD_NATIVE_LOG) {
    const row = require('node:fs')
      .readFileSync(process.env.BOARD_NATIVE_LOG, 'utf8')
      .split('\n')
      .find((line) => line.startsWith('Team '));
    const native = JSON.parse(row.slice(5));
    await page.evaluate(
      ({ q, native }) => {
        values[q].items[0].batch = native.id;
        window.live = native;
      },
      { q: queue, native },
    );
    await tab('events');
    await scan();
    await contains('#outcome', /已交付 4\/5/);
    await contains('#outcome', /#5 失败/);
    assert.equal(await $('#outcome article').count(), 0);
  }
  await page.evaluate((q) => {
    values[q].items = [{ ...values[q].items[0], batch: 'event-123' }];
    window.live = {
      id: 'event-123', goal:values[q].items[0].text,
      workers: [
        { role: '实现', deps: [], state: 'failed', session: 's1', attempt: 1, text: 'permission denied' },
        { role: '验证', deps: [1], state: 'blocked', session: 's2', attempt: 1 },
      ],
    };
  }, queue);
  await tab('events');
  await scan();
  await contains('#outcome', /最小权限/);
  await contains('#outcome', /前置步骤 #1/);
  assert.equal(await $('#outcome article').count(), 0);
  await page.evaluate(() => {
    window.hold = 'flow-state';
  });
  await select('rounds', '6');
  await click('#startEvents');
  await page.waitForFunction(() => !!window.release);
  await click('#stopEvents');
  await state(/已暂停/);
  await page.evaluate(() => {
    window.hold = null;
    release();
    window.release = null;
  });
  const polls = await count('flow-state');
  await page.clock.fastForward(17000);
  assert.equal(await count('flow-state'), polls);
  await page.evaluate(() => (window.unlinked = true));
  await select('rounds', '1');
  await scan();
  await contains('#eventInfo', /关联来源/);
  await page.evaluate(() => {
    window.unlinked = false;
    live.id = 'other';
  });
  await scan();
  await contains('#eventInfo', /未匹配/);
  await page.evaluate(() => {
    live.id = 'event-123';
    live.storage_error = true;
  });
  await scan();
  assert.equal(await $('#outcome article').count(), 0);
  await page.evaluate(() => {
    live.storage_error = false;
    for (const w of live.workers) w.state = 'done';
    live.workers[0].deliveryReport = '订单退款按原始支付金额逐笔校验，保留分币精度。';
    live.workers[1].text = '已验证多笔退款与重复请求。';
  });
  await scan();
  await contains('#outcome', /交付摘要/);
  await click('#outcome article:first-of-type button');
  assert.ok(await $('#scope').isDisabled());
  await tab('editor');
  await notice(/提交或放弃/);
  await page.evaluate(() => live.workers[0].attempt++);
  await click('#submitFact');
  await notice(/报告已变化/);
  assert.equal(await count('bots-set'), 0);
  await click('#discard');
  await scan();
  await click('#outcome article:first-of-type button');
  await $('#excerpt').fill('每笔退款金额使用整数分，按原支付金额校验。');
  await select('category', '开发规范');
  await require('./theme.cjs')(page, $, () => shot('event-summary'));
  assert.match(await $('#excerpt').inputValue(), /整数分/);
  await click('#submitFact');
  await notice(/等待人工审核/);
  const record = await page.evaluate((k) => values[k], facts);
  assert.equal(record.items[0].state, 'pending');
  assert.equal(record.items[0].kind, '开发规范');
  assert.match(record.items[0].origin, /event-123/);
  assert.doesNotMatch(JSON.stringify(record), /重复请求|个人记忆/);
  await click('#outcome article:first-of-type button');
  await $('#excerpt').fill(record.items[0].text);
  await click('#submitFact');
  await notice(/相同条目/);
  await click('#discard');
  await select('rounds', '3');
  await click('#startEvents');
  await state(/还可检查 2/);
  await tab('editor');
  const n = await count('flow-state');
  await page.clock.fastForward(17000);
  assert.equal(await count('flow-state'), n);
  await tab('events');
  await state(/未开启/);
  await page.evaluate(() => (window.hold = 'flow-state'));
  await click('#startEvents');
  await page.waitForFunction(() => !!window.release);
  await page.evaluate(() => {
    change('elsewhere');
    release();
  });
  await $('#editor').waitFor();
  assert.equal(await $('#outcome').textContent(), '');
  assert.equal(await count('bots-set'), 1);
  for (const id of ['flow-start', 'flow-control', 'bot-open', 'plan', 'watch-notify'])
    assert.equal(await count(id), 0);
  console.log(
    'Events, ordered team scoring, budget, pause, late replies, failure hints and pending knowledge passed',
  );
};
