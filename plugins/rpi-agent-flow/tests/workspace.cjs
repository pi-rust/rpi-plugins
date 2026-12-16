const assert = require('node:assert/strict');
module.exports = async ({ page, $, click, idle, shot, calls, topic, project, b, from }) => {
  const detail = $('#detailPane');
  const back = () => click('#returnDetail');
  const refresh = async () => {
    await click('#reload');
    await idle();
  };
  const noOverflow = async () =>
    assert.ok(await $('body').evaluate((body) => body.scrollWidth <= body.clientWidth));
  await $('#query').fill('满减边界');
  await click('[data-kind=approval] [data-open=task]');
  assert.ok(await $('#overview').isHidden());
  assert.match(await detail.innerText(), /任务详情/);
  assert.match(await detail.innerText(), /已交付 0\/5/);
  assert.match(await detail.innerText(), /依赖 #1 待审批/);
  assert.match(await detail.innerText(), /关联交接/);
  assert.doesNotMatch(await detail.innerText(), /private-worker|私有提示/);
  await noOverflow();
  await shot('workspace-task');
  assert.equal(await detail.locator('svg path').count(), 3);
  assert.equal(await detail.locator('[data-edge="3-4"]').count(), 1);
  await detail.locator('.step-link').nth(3).click();
  assert.ok(await detail.locator('[data-worker-step="3"]').evaluate((el) => document.activeElement === el));
  assert.equal(await detail.locator('[aria-current=step]').getAttribute('data-worker-step'), '3');
  await click('[data-chart=duration]');
  assert.match(await $('.duration-chart').innerText(), /暂无可靠时间/);
  await page.evaluate((t) => {
    const workers = live[t].workers;
    workers[0].state = 'done';
    workers[1].state = 'done';
    workers[0].start = 0;
    workers[0].end = 1920;
    workers[1].start = 1920;
    workers[1].end = 3220;
    workers[2].start = 1940;
    workers[2].end = 6200;
    workers[3].start = 64000;
    workers[3].deps = [2, 3];
    workers[3].end = 5;
    workers[4].start = 3500;
  }, topic);
  await refresh();
  assert.equal(await $('[data-chart=duration]').getAttribute('aria-pressed'), 'true');
  assert.match(await $('.duration').first().innerText(), /0.00 秒 → .1.92 秒/);
  assert.match(await $('.duration').nth(3).innerText(), /暂无可靠时间/);
  assert.equal(await $('.duration').nth(3).locator('.segment').count(), 0);
  await detail.evaluate((el) => {
    el.scrollTop = 0;
    scrollTo(0, 0);
  });
  assert.match(await $('.duration').first().innerText(), /用时 1.92 秒/);
  assert.equal(
    await $('.duration .segment')
      .nth(2)
      .evaluate((el) => el.style.width.length > 0 && parseFloat(el.style.width) > 60),
    true,
  );
  await shot('task-duration');
  await click('[data-chart=deps]');
  assert.equal(await detail.locator('svg path').count(), 4);
  assert.equal(await detail.locator('[data-edge="2-4"]').count(), 1);
  await detail.getByText('定位待处理 #5').click();
  assert.ok(await detail.locator('[data-worker-step="4"]').evaluate((el) => document.activeElement === el));
  await detail.locator('.entry [data-open=member]').first().click();
  assert.match(await detail.innerText(), /成员详情/);
  assert.match(await detail.innerText(), /测试设计/);
  assert.doesNotMatch(await detail.innerText(), /缺少交付说明/);
  await page.setViewportSize({ width: 310, height: 720 });
  await noOverflow();
  await require('./theme.cjs')(page, $, () => shot('workspace-member'));
  await back();
  await page.evaluate((t) => {
    live[t].workers[4].role = '处理很长的任务标题'.repeat(8);
  }, topic);
  await refresh();
  await noOverflow();
  await page.evaluate((t) => {
    live[t].workers[4].role = '协调';
  }, topic);
  await detail.getByText('任务时间线').click();
  await page.evaluate((t) => {
    live[t].workers[0].state = 'done';
    live[t].workers[0].text = '不显示原始交付报告';
  }, topic);
  await refresh();
  assert.match(await detail.innerText(), /已交付 2\/5/);
  assert.ok(
    await detail
      .locator('details')
      .first()
      .evaluate((el) => el.open),
  );
  assert.doesNotMatch(await detail.innerText(), /不显示原始交付报告/);
  await page.setViewportSize({ width: 1160, height: 820 });
  await detail.getByText('任务时间线').click();
  assert.ok(
    await detail.evaluate(
      (el) => el.querySelector('.detail-nav').getBoundingClientRect().top >= el.getBoundingClientRect().top,
    ),
  );
  await detail.evaluate((el) => {
    el.scrollTop = 0;
    scrollTo(0, 0);
  });
  assert.ok(await $('#overview').isVisible());
  await noOverflow();
  await shot('workspace-wide');
  await click('#overview [data-kind=failed] [data-open=task]');
  assert.match(await $('#returnDetail').innerText(), /返回列表/);
  await back();
  assert.ok(await detail.isHidden());
  assert.equal(await $('#query').inputValue(), '满减边界');
  await click('#reset');
  await click('[data-section=members]');
  await $('[data-kind=member]')
    .filter({ hasText: /测试设计/ })
    .first()
    .locator('[data-open=member]')
    .click();
  await page.evaluate(
    ({ project, b }) => (values[project] = values[project].filter((bot) => bot.key !== b)),
    { project, b },
  );
  await refresh();
  assert.match(await detail.innerText(), /原记录已变化/);
  assert.equal(await detail.locator('.hero').count(), 0);
  await back();
  await click('[data-section=goals]');
  await $('#center article').filter({ hasText: '核对退款规则' }).locator('[data-open=task]').click();
  assert.match(await detail.innerText(), /实现与验收/);
  await page.evaluate(
    (k) => (values[k].items = values[k].items.filter((i) => i.id !== '3'.repeat(32))),
    from,
  );
  await refresh();
  assert.match(await detail.innerText(), /原记录已变化/);
  await back();
  await $('#query').fill('不会命中的搜索');
  await $('.empty-workspace').getByText('清除筛选').click();
  assert.equal(await $('#query').inputValue(), '');
  await page.evaluate((k) => {
    window.profilesBefore = values[k];
    values[k] = {};
  }, project);
  await click('#reload');
  await $('#workspaceStatus[data-state=error]').waitFor();
  assert.ok(await $('#board').isHidden());
  await page.evaluate((k) => (values[k] = profilesBefore), project);
  await refresh();
  await page.evaluate(() => (window.hold = true));
  await click('#reload');
  await page.waitForFunction(() => !!window.release);
  assert.equal(await $('#workspaceStatus').getAttribute('data-state'), 'loading');
  assert.ok(await $('#overview').isVisible());
  await page.evaluate(() => {
    change('elsewhere');
    release();
  });
  await $('.empty-workspace').waitFor();
  assert.equal(await detail.textContent(), '');
  assert.doesNotMatch(await $('#board').textContent(), /订单服务|退款|项目经理/);
  assert.deepEqual(await calls(), []);
  assert.equal(await page.evaluate(() => calls.some((c) => c.action === 'bots-set')), false);
  console.log(
    'Workspace stacked navigation, split view, task/member identity, loading, empty states and retry passed',
  );
};
