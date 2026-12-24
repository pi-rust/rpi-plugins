const assert = require('node:assert/strict');
module.exports = async ({ page, $, click, tab, row, count, shot, topic, queue, project, profiles }) => {
  const key = 'flow.long.v1:' + topic;
  const stored = () => page.evaluate((k) => values[k], key);
  const press = (name) => $('#longBody').getByRole('button', { name, exact: true }).click();
  const see = (text) => $('#longBody').getByText(text, { exact: false }).first().waitFor();
  const ready = async () => {
    await $('#dashboard[aria-busy=false]').waitFor();
  };
  const tick = async () => {
    await ready();
    await page.clock.fastForward(21000);
    await ready();
  };
  const answer = {
    summary: '已验证折扣门槛，退款场景仍缺少回归证据。',
    tasks: [
      { role: '测试设计', task: '补充部分退款的边界用例' },
      { role: '代码审查', task: '检查退款后优惠分摊' },
    ],
  };
  await page.evaluate(
    ({ queue, project, profiles, answer }) => {
      values[project] = profiles;
      values[queue].project = project;
      window.advice = answer;
      live.workers.forEach((w, i) => {
        w.text = '报告 ' + i;
        w.state = i === 0 ? 'approval' : 'running';
      });
      switchProject('one');
    },
    { queue, project, profiles, answer },
  );
  await $('#deskMeta')
    .filter({ hasText: /已关联/ })
    .waitFor();
  await tab('goals');
  await row('核对订单折扣').getByText('跟踪长期目标').click();
  assert.equal(await $('#longSource').inputValue(), topic);
  await $('#objective').fill('发布结算模块，折扣与退款边界全部通过');
  await press('开始跟踪');
  await see('待审批');
  assert.equal((await stored()).steps[0].id, '2'.repeat(32));
  assert.equal(await $('#longBudget').count(), 0);
  await page.evaluate(() => (live.workers[0].state = 'done'));
  await tick();
  await $('#longBudget').selectOption('2');
  await press('授权自动复盘');
  await see('剩余 2 轮');
  assert.equal(await count('plan'), 0);
  await page.evaluate(() => (live.workers[1].state = 'blocked'));
  await tick();
  await see('依赖阻塞');
  await see('已暂停');
  await page.evaluate(() => (live.workers[1].state = 'running'));
  await tick();
  await $('#longBudget').selectOption('2');
  await press('授权自动复盘');
  await see('剩余 2 轮');
  await page.evaluate(() => live.workers.forEach((w) => (w.state = 'done')));
  await tick();
  await $('#nextStep').waitFor();
  assert.equal(await count('plan'), 1);
  assert.equal((await stored()).calls, 1);
  const request = await page.evaluate(() => calls.find((c) => c.action === 'plan').args);
  assert.deepEqual(Object.keys(request).sort(), ['model', 'prompt']);
  assert.deepEqual(request.model, profiles[0].model);
  assert.ok(Buffer.byteLength(request.prompt) <= 4096);
  assert.match(request.prompt, /报告 2/);
  assert.doesNotMatch(request.prompt, /secret-session|订单金额以分为单位|报告附文件位置/);
  await page.evaluate(() => {
    workspace.project.name = '订单服务';
    workInspectorPanelEvent(JSON.stringify({ type: 'hostState', field: 'workspace', value: workspace }));
  });
  await page.setViewportSize({ width: 390, height: 970 });
  await shot('bot-long');
  await $('#nextStep').fill('测试设计：核验全额和部分退款');
  await require('./theme.cjs')(page, $, () => shot('long-dark'));
  await tick();
  assert.equal(await count('plan'), 1);
  assert.equal(await $('#nextStep').inputValue(), '测试设计：核验全额和部分退款');
  await page.evaluate(() => live.workers[1].attempt++);
  await press('确认加入下一里程碑');
  await $('#longState')
    .filter({ hasText: /发生变化|已变化/ })
    .waitFor();
  assert.equal((await stored()).steps.length, 1);
  await page.evaluate(() => live.workers[1].attempt--);
  await click('#reload');
  await $('#deskMeta')
    .filter({ hasText: /已关联/ })
    .waitFor();
  await tab('long');
  await $('#longSource').selectOption(topic);
  await $('#nextStep').waitFor();
  await ready();
  assert.equal(
    await $('#longBody')
      .getByText(/自动复盘剩余/)
      .count(),
    0,
  );
  await page.evaluate(() => (window.loseQueue = true));
  await press('确认加入下一里程碑');
  await see('回执待核对');
  const intent = (await stored()).intent;
  await tick();
  await press('核对原入队记录');
  await see('里程碑 2');
  const second = await stored();
  assert.equal(second.steps[1].id, intent.id);
  assert.equal(second.steps[0].summary, answer.summary);
  assert.equal(
    await page.evaluate(({ queue, intent }) => values[queue].items.filter((i) => i.id === intent.id).length, {
      queue,
      intent,
    }),
    1,
  );
  await $('#longBudget').selectOption('2');
  await press('授权自动复盘');
  await see('剩余 2 轮');
  const dispatch = async (id) =>
    page.evaluate(
      ({ queue, id }) => {
        const item = values[queue].items.at(-1);
        item.batch = id;
        live.id = id;
        live.goal = item.text;
        live.workers.forEach((w) => {
          w.state = 'done';
          w.text = '完成 ' + id;
        });
      },
      { queue, id },
    );
  await dispatch('two');
  await tick();
  await $('#nextStep').waitFor();
  await see('剩余 1 轮');
  await $('#nextStep').fill('审查员：复核发版清单');
  await press('确认加入下一里程碑');
  await see('里程碑 3');
  await dispatch('three');
  await tick();
  await $('#nextStep').waitFor();
  assert.equal(await count('plan'), 3);
  assert.equal(
    await $('#longBody')
      .getByText(/自动复盘剩余/)
      .count(),
    0,
  );
  await $('#nextStep').fill('审查员：核对最终报告');
  await press('确认加入下一里程碑');
  await see('里程碑 4');
  await dispatch('four');
  await tick();
  assert.equal(await count('plan'), 3);
  await page.evaluate(() => (window.deferPlan = true));
  await press('授权自动复盘');
  await page.waitForFunction(() => !!window.finishPlan);
  assert.ok((await stored()).flight);
  await press('暂停自动复盘');
  await page.evaluate(() => {
    finishPlan();
    window.finishPlan = null;
  });
  await ready();
  assert.ok(!(await stored()).advice);
  await press('授权自动复盘');
  await page.waitForFunction(() => !!window.finishPlan);
  await page.evaluate(() => {
    live.workers[0].text = '新报告';
    finishPlan();
    window.finishPlan = null;
    window.deferPlan = false;
  });
  await ready();
  assert.ok(!(await stored()).advice);
  await tick();
  await page.evaluate(() => (window.advice.tasks[0].tools = 'edit'));
  await press('授权自动复盘');
  await $('#longState')
    .filter({ hasText: /格式异常/ })
    .waitFor();
  await ready();
  assert.ok(!(await stored()).advice);
  await page.evaluate(() => (window.deferPlan = true));
  await press('授权自动复盘');
  await page.waitForFunction(() => !!window.finishPlan);
  await tab('home');
  await page.evaluate(() => {
    finishPlan();
    window.finishPlan = null;
    window.deferPlan = false;
  });
  await tab('long');
  await $('#longSource').selectOption(topic);
  await see('上次复盘回执未知');
  const plans = await count('plan');
  await tick();
  assert.equal(await count('plan'), plans);
  await page.evaluate((answer) => {
    window.advice = answer;
    live.workers[0].text = '验证✅'.repeat(2000);
  }, answer);
  await tick();
  await press('已核对，重新授权');
  await $('#nextStep').waitFor();
  assert.ok(
    await page.evaluate(() =>
      calls
        .filter((c) => c.action === 'plan')
        .every((c) => new TextEncoder().encode(c.args.prompt).length <= 4096),
    ),
  );
  await page.evaluate(() => live.workers[0].attempt++);
  await tick();
  await see('旧建议已停用');
  await $('#longBody summary').last().click();
  await press('丢弃失效建议并暂停');
  await see('已暂停');
  await press('授权自动复盘');
  await $('#nextStep').waitFor();
  await page.evaluate(() => (window.rejectQueue = true));
  await $('#nextStep').fill('检查员：验收覆盖率');
  await press('确认加入下一里程碑');
  await see('入队回执待核对');
  await press('核对原入队记录');
  await $('#longState')
    .filter({ hasText: /未找到原记录/ })
    .waitFor();
  await $('#longBody summary').last().click();
  await press('已核对未入队，撤销本次申请');
  await $('#nextStep').waitFor();
  await ready();
  assert.ok(!(await stored()).intent);
  assert.equal(await count('flow-start'), 0);
  assert.equal(await count('flow-control'), 0);
  await $('#longBody summary').last().click();
  await press('结束跟踪');
  await see('已结束跟踪');
  await $('#longBody summary').last().click();
  await press('清除跟踪记录并重新选择');
  await $('#objective').waitFor();
  assert.equal(await stored(), null);
  console.log(
    'Long goals: automatic review, budgets, pause, stale delivery, interrupted writes, recovery and manual handoff passed',
  );
};
