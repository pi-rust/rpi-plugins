// Run the same interactions against a staged or archived enhanced bundle.
const assert = require('node:assert/strict');
module.exports = async ({ page, $, click, idle, topic, project, from }) => {
  const refresh = async () => {
    await click('#reload');
    await idle();
  };
  const key = project.replace('bots.v1', 'center.v1');
  const report = $('#detailPane').getByText('查看交付报告', { exact: true });
  const observations = {};
  assert.equal(await $('#scopes article').count(), 0);
  assert.equal(await $('#stages button').count(), 0);
  observations.unusedFactsReads = await page.evaluate(
    (k) => calls.filter((i) => i.args.key === k).length,
    project.replace('bots.v1', 'facts.v1'),
  );
  await page.evaluate((t) => {
    Object.assign(live[t].workers[0], { state: 'done', end: 2711, deliveryReport: '本轮交付' });
  }, topic);
  await refresh();
  await click('[data-section=teams]');
  await $('#center [data-open=task]').first().click();
  await report.first().click();
  await $('#detailPane').getByText('本轮交付', { exact: true }).waitFor();
  await page.setViewportSize({ width: 1000, height: 820 });
  await $('#query').fill('发布小组');
  assert.equal(await $('#detailPane').getByText('本轮交付', { exact: true }).count(), 1);
  await $('#query').fill('');
  await page.evaluate((t) => (live[t].workers[0].deliveryReport = '修订交付'), topic);
  await refresh();
  observations.staleReport = (await $('#detailPane').textContent()).includes('本轮交付');
  await click('#returnDetail');
  await click('[data-section=goals]');
  const locate = async (text) => {
    await $('#center article').filter({ hasText: text }).getByText('定位此目标').click();
    await idle();
  };
  await locate('另一待办');
  await page.evaluate((k) => (values[k] = { ...values[k], id: '7'.repeat(32) }), key);
  await locate('核对退款规则');
  observations.overwritten = await page.evaluate((k) => values[k].id !== '7'.repeat(32), key);
  await click('[data-section=action]');
  await page.evaluate((t) => (live[t].workers[0].state = 'approval'), topic);
  await refresh();
  await page.evaluate((t) => (live[t].workers[0].role = '替换岗位'), topic);
  await $('[data-kind=approval]').getByText('查看审批').click();
  await idle();
  assert.equal(await page.evaluate(() => calls.filter((i) => i.action === 'flow-open').length), 0);
  await page.evaluate((t) => (live[t].workers[0].role = '测试设计'), topic);
  await refresh();
  await click('#newTask');
  await $('dialog textarea').fill('刷新失败时保留输入');
  await page.evaluate((k) => {
    window.savedProfiles = values[k];
    values[k] = {};
  }, project);
  const count = () => page.evaluate(() => calls.length);
  const before = await count();
  await page.clock.fastForward(30000);
  assert.equal(await count(), before);
  observations.lostDraft = (await $('dialog textarea').count()) === 0;
  console.log('Workspace regression probes', observations);
  assert.deepEqual(observations, {
    unusedFactsReads: 0,
    staleReport: false,
    overwritten: false,
    lostDraft: false,
  });
  assert.equal(await $('dialog textarea').inputValue(), '刷新失败时保留输入');
  await page.evaluate((k) => (values[k] = savedProfiles), project);
  await click('dialog .plain');
  await idle();
  const factsKey = project.replace('bots.v1', 'facts.v1');
  await page.evaluate((k) => (window.delayKey = k), factsKey);
  await click('[data-section=facts]');
  await page.waitForFunction(() => !!window.deliver);
  await click('[data-section=teams]');
  await page.evaluate((k) => (values[k].items[0].text = '修订后的项目约定'), factsKey);
  await click('[data-section=facts]');
  await $('#center').getByText('修订后的项目约定').waitFor();
  await page.evaluate(() => deliver());
  await refresh();
  assert.doesNotMatch(await $('#center').innerText(), /按分结算/);
  await page.evaluate(() => (window.hold = true));
  await click('#reload');
  await page.waitForFunction(() => !!window.release);
  await click('#newTask');
  await $('dialog textarea').fill('进行中刷新失败');
  await page.evaluate((k) => {
    values[k] = {};
    window.hold = false;
    release();
  }, project);
  await $('#workspaceStatus[data-state=error]').waitFor();
  assert.equal(await $('dialog textarea').inputValue(), '进行中刷新失败');
  await page.evaluate((k) => (values[k] = savedProfiles), project);
  await click('dialog .plain');
  await $('#workspaceStatus:not([data-state=error])').waitFor();
  await idle();
  await click('[data-section=goals]');
  const item = $('#center article').filter({ hasText: '另一待办' });
  await item.locator('[data-open=task]').click();
  await $('#detailPane').getByText('编辑待办').click();
  await $('dialog textarea').fill('不覆盖已派发任务');
  await page.evaluate((k) => (values[k].items[0].ticket = '1'.repeat(32)), from);
  await click('dialog .primary');
  await $('dialog [role=alert]').filter({ hasText: /变化/ }).waitFor();
  assert.equal(await page.evaluate((k) => values[k].items[0].text, from), '另一待办');
  assert.equal(await $('dialog textarea').inputValue(), '不覆盖已派发任务');
};
