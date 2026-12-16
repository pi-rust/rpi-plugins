const assert = require('node:assert/strict');
module.exports = async ({ page, $, click, idle, shot, calls, project, from, topic, b, mail }) => {
  const dest = 'flow.goals.v1:' + b + ':none',
    target = b + ':none',
    key = project.replace('bots.v1', 'facts.v1');
  const visit = (id) => click(`[data-section=${id}]`),
    save = () => click('dialog button.primary'),
    cancel = () => click('dialog button.plain'),
    field = $('dialog textarea'),
    pick = $('dialog select[aria-label="分配给"]'),
    note = $('dialog [role=alert]');
  const read = (k) => page.evaluate((k) => values[k], k),
    writes = () => page.evaluate(() => calls.filter((c) => c.action === 'bots-set').length);
  const refresh = async () => {
    await click('#reload');
    await idle();
  };
  const noOverflow = async () =>
    assert.ok(
      await $('body').evaluate(
        (el) =>
          el.scrollWidth <= innerWidth + 1 &&
          [...el.querySelectorAll('dialog')].every((d) => d.scrollWidth <= d.clientWidth + 1),
      ),
    );
  await page.evaluate(
    ({ key, mail, topic }) => {
      const facts = values[key].items;
      for (const [n, state] of ['pending', 'expired'].entries())
        facts.push({
          ...facts[0],
          state,
          id: String(n).repeat(32),
          rev: String(n + 2).repeat(32),
          text: '未审核或失效',
        });
      values[mail].items[0].to[1].done = Date.now();
      values['flow.long.v1:' + topic].roadmap = [
        { text: '发布回归结果', route: { id: 'release', version: 1, title: '发布' } },
      ];
    },
    { key, mail, topic },
  );
  await refresh();
  assert.equal(await $('[data-kind=mail]').count(), 1);
  await visit('messages');
  assert.equal(await $('[data-kind=mail]').count(), 2);
  await $('#query').fill('已补充边界用例');
  assert.equal(await $('[data-kind=mail]').count(), 1);
  await $('#query').fill('');
  await visit('facts');
  await $('#center').getByText('按分结算。').waitFor();
  assert.match(await $('#center').innerText(), /按分结算/);
  assert.doesNotMatch(await $('#center').innerText(), /未审核或失效/);
  await visit('plans');
  assert.match(await $('#center').innerText(), /发布回归结果/);
  await shot('hub-plans');
  await click('#center [data-open=task]');
  assert.match(await $('#detailPane').innerText(), /验收满减边界/);
  await click('#returnDetail');
  await visit('teams');
  await shot('hub-team');
  await $('#center').getByText('查看团队任务').click();
  assert.ok((await $('#group').inputValue()).endsWith('e'.repeat(32)));
  await click('[data-view=center]');
  await click('#reset');
  await $('#center').getByText('测试设计', { exact: true }).click();
  await $('#detailPane').getByText('分配任务').click();
  assert.equal(await pick.inputValue(), target);
  await field.fill('验证跨月退款与部分退款');
  await require('./theme.cjs')(page, $, () => shot('hub-assign'));
  assert.equal(await field.inputValue(), '验证跨月退款与部分退款');
  await page.setViewportSize({ width: 310, height: 720 });
  await noOverflow();
  await save();
  await $('dialog').waitFor({ state: 'detached' });
  await idle();
  assert.equal(await $('#topic').inputValue(), target);
  assert.equal((await read(dest)).items.length, 2);
  const added = (await read(dest)).items[1];
  assert.deepEqual(Object.keys(added).sort(), ['id', 'text']);
  assert.match(added.id, /^[0-9a-f]{32}$/);
  const open = async () => {
    await $('#center article').filter({ hasText: '跨月' }).locator('[data-open=task]').click();
    await $('#detailPane').getByText('编辑待办').click();
  };
  await open();
  assert.ok(await pick.isDisabled());
  assert.equal(await field.inputValue(), added.text);
  await field.fill('复测跨月退款');
  await save();
  await $('dialog').waitFor({ state: 'detached' });
  await idle();
  assert.deepEqual((await read(dest)).items[1], { ...added, text: '复测跨月退款' });
  await click('#newTask');
  assert.equal(await pick.inputValue(), target);
  await field.fill('复测跨月退款');
  await save();
  await note.filter({ hasText: '相同' }).waitFor();
  await idle();
  await field.fill('中'.repeat(301));
  await save();
  assert.match(await note.innerText(), /900/);
  await cancel();
  await open();
  await page.evaluate((k) => (values[k].items[1].ticket = 'f'.repeat(32)), dest);
  await save();
  await note.filter({ hasText: '已变化' }).waitFor();
  await idle();
  await cancel();
  assert.equal(await $('#detailPane').getByText('编辑待办').count(), 0);
  await click('#returnDetail');
  await click('#newTask');
  await pick.selectOption(topic);
  await field.fill('不要写到旧成员');
  await page.evaluate((k) => (values[k][0].name = '更名'), project);
  await save();
  await note.filter({ hasText: '已变化' }).waitFor();
  await idle();
  await cancel();
  assert.equal(await writes(), 2);
  assert.deepEqual(await calls(), []);
  assert.equal((await read(from)).items.length, 4);
  await click('#newTask');
  await pick.selectOption(topic);
  await field.fill('存储失败时保留正文');
  await page.evaluate(() => (window.rejectWrite = true));
  await save();
  await note.filter({ hasText: '存储失败' }).waitFor();
  await idle();
  assert.equal(await field.inputValue(), '存储失败时保留正文');
  assert.equal((await read(from)).items.length, 4);
  await field.fill('本项目编辑内容');
  await page.evaluate(() => change('other'));
  await $('dialog').waitFor({ state: 'detached' });
  await $('#newTask').waitFor({ state: 'hidden' });
  assert.doesNotMatch(await $('body').textContent(), /本项目编辑内容|复测跨月/);
  console.log(
    'Unified workspace navigation, scoped assignment, stale edit checks, theme and project isolation passed',
  );
};
