const assert = require('node:assert/strict');
module.exports = async ({ page, $, click, shot, idle, calls, topic, project, from, now, b }) => {
  const section = (id) => click(`[data-section=${id}]`),
    read = () => page.evaluate((k) => values[k].items, from),
    refresh = async () => {
      await click('#reload');
      await idle();
    },
    detail = $('#detailPane'),
    save = async () => {
      await click('dialog .primary');
      await $('dialog').waitFor({ state: 'detached' });
      await idle();
    },
    due = $('dialog input[type=datetime-local]'),
    rank = $('dialog [aria-label="优先级"]'),
    cards = $('#center article'),
    edit = async () => {
      await cards.filter({ hasText: '检查离线订单' }).locator('[data-open=task]').click();
      await detail.getByText('编辑待办').click();
    };
  await click('#newTask');
  await $('dialog [aria-label="分配给"]').selectOption(topic);
  await $('dialog textarea').fill('检查离线订单');
  await rank.selectOption({ index: 2 });
  await due.fill('2027-01-04T09:02');
  await shot('schedule-new');
  await save();
  const initial = (await read()).at(-1);
  assert.equal(initial.due, now + 120000);
  assert.equal(initial.rank, 2);
  assert.match(await cards.first().innerText(), /紧急优先/);
  assert.doesNotMatch(await cards.first().innerText(), /已逾期/);
  await edit();
  assert.equal(await due.inputValue(), '2027-01-04T09:02');
  await rank.selectOption({ index: 1 });
  await save();
  assert.deepEqual((await read()).at(-1), { ...initial, rank: 1 });
  await page.clock.fastForward(130000);
  await $('#workspaceStatus').filter({ hasText: '项目逾期 1' }).waitFor();
  await idle();
  await section('action');
  assert.match(await $('[data-priority=late]').innerText(), /逾期 1/);
  await click('[data-priority=late]');
  assert.equal(await cards.count(), 1);
  assert.match(await cards.innerText(), /检查离线订单/);
  await shot('schedule-late');
  await section('goals');
  await edit();
  await due.fill('');
  await rank.selectOption({ index: 0 });
  await save();
  assert.deepEqual((await read()).at(-1), { id: initial.id, text: initial.text });
  await page.evaluate(
    ({ k, now }) => {
      const items = values[k].items;
      for (const i of items) i.due = now - 60000;
      items[0].ticket = '1'.repeat(32);
      items[2].rank = 2;
    },
    { k: from, now },
  );
  await refresh();
  await section('action');
  assert.equal(await $('[data-priority=late]').innerText(), '逾期 3');
  await click('[data-priority=late]');
  assert.equal(await cards.count(), 3);
  assert.doesNotMatch(await $('#center').innerText(), /核对旧订单|另一待办/);
  await section('teams');
  assert.match(await $('#center').innerText(), /已交付 0\/2/);
  await page.evaluate((t) => {
    const run = live[t];
    run.workers.forEach((w, i) => {
      w.state = 'done';
      w.text = '旧轮次正文';
      w.deliveryReport = '公开报告' + i;
      w.end = 7000;
    });
  }, topic);
  await refresh();
  assert.match(await $('#center').innerText(), /已交付 2\/2/);
  assert.deepEqual(await $('#center .presence').allTextContents(), ['已交付', '已交付']);
  await $('#query').fill('发布小组');
  assert.match(await $('#center').innerText(), /已交付 2\/2/);
  await $('#query').fill('');
  await shot('schedule-team');
  await section('action');
  assert.equal(await $('[data-priority=late]').innerText(), '逾期 2');
  await section('teams');
  await $('#center [data-open=task]').first().click();
  assert.doesNotMatch(await detail.textContent(), /公开报告|旧轮次正文/);
  assert.ok(await detail.getByText('定位复盘').isVisible());
  await detail.getByText('接收人', { exact: true }).first().click();
  assert.match(await detail.innerText(), /测试设计/);
  await click('#returnDetail');
  const reports = detail.getByText('查看交付报告', { exact: true });
  await reports.first().click();
  await detail.getByText('公开报告0', { exact: true }).waitFor();
  await detail.getByText('公开报告0', { exact: true }).scrollIntoViewIfNeeded();
  await shot('schedule-report');
  assert.doesNotMatch(await detail.textContent(), /旧轮次正文|公开报告1/);
  await page.evaluate((t) => live[t].workers[1].attempt++, topic);
  await reports.first().click();
  await detail.getByText(/交付已变化/).waitFor();
  assert.doesNotMatch(await detail.textContent(), /公开报告1/);
  await refresh();
  assert.doesNotMatch(await detail.textContent(), /公开报告0/);
  await page.evaluate((t) => {
    live[t].workers[2].pending = true;
  }, topic);
  await reports.nth(2).click();
  await detail.getByText(/交付已变化/).waitFor();
  assert.doesNotMatch(await detail.textContent(), /公开报告2/);
  await page.evaluate((t) => {
    live[t].workers[2].pending = false;
  }, topic);
  await detail.getByText('定位复盘').click();
  await idle();
  const focus = await page.evaluate((k) => values[k.replace('bots.v1', 'center.v1')], project);
  assert.equal(focus.source, topic);
  assert.equal(focus.id, (await read())[1].id);
  assert.deepEqual(await calls(), []);
  console.log(
    'Local deadlines, overdue transitions, queue metadata, team progress and fresh delivery reports passed',
  );
};
