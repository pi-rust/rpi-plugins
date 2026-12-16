const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
module.exports = async ({ page, $, click, idle, shot, topic, project, from, b, a, mail, now, calls }) => {
  const fingerprint = require('node:vm').runInNewContext(
    fs.readFileSync(path.join(__dirname, '../src/fingerprint.js'), 'utf8') + '\nfingerprint',
    { TextEncoder },
  );
  const portfolio = project.replace('bots.v1', 'portfolio.v1'),
    facts = project.replace('bots.v1', 'facts.v1'),
    second = b + ':none',
    refresh = async () => {
      await click('#reload');
      await idle();
    },
    home = $('.home-summary'),
    detail = $('#detailPane'),
    plan = $('[data-fold=project-order]'),
    leads = $('[data-fold=home-leads]'),
    width = async (width) => {
      await page.setViewportSize({ width, height: 950 });
      assert.ok(await $('body').evaluate((el) => el.scrollWidth <= innerWidth), `overflow at ${width}`);
    },
    back = () => click('#returnDetail');
  assert.match(await home.innerText(), /完成结算发布/);
  const state = await page.evaluate(() => values),
    task = state[from].items[1],
    review = state['flow.goals.v1:' + second].items[0],
    later = state[from].items[2];
  const links = [task, review, later].map((x, i) => ({
    source: [topic, second, topic][i],
    id: x.id,
    rev: fingerprint(x.text),
    deps: [[], [1], [1, 2]][i],
  }));
  await page.evaluate(
    ({ portfolio, project, from, topic, now, links }) => {
      values[portfolio] = {
        project,
        objective: '结算发布 · 核对优惠与退款规则',
        updated: now,
        links,
        notes: [],
      };
      values[from].items[2].refs = ['6'.repeat(32)];
      live[topic].workers.length = 2;
    },
    { portfolio, project, from, topic, now, links },
  );
  await refresh();
  await width(310);
  assert.match(await home.innerText(), /先核对 #1/);
  assert.match(await home.innerText(), /0\/3 已交付/);
  assert.equal(await page.evaluate((k) => calls.filter((x) => x.args.key === k).length, facts), 0);
  await plan.locator('summary').click();
  assert.equal(await plan.locator('.plan-line').count(), 3);
  assert.match(await plan.innerText(), /等待 #1、#2/);
  await width(408);
  await page
    .frameLocator('iframe')
    .locator('body')
    .evaluate(() => scrollTo(0, 0));
  await shot('home-plan');
  await plan.locator('button').last().click();
  assert.match(await detail.innerText(), /项目任务 #3/);
  await detail.getByText('前置 #1 验收满减边界').click();
  assert.match(await detail.innerText(), /下游 #2/);
  await back();
  assert.match(await detail.innerText(), /项目任务 #3/);
  await back();
  await page.evaluate(
    ({ topic, second }) => {
      for (const key of [topic, second])
        for (const w of live[key].workers)
          Object.assign(w, { state: 'done', deliveryReport: '完整证据，不直接展示' });
    },
    { topic, second },
  );
  await refresh();
  assert.match(await home.innerText(), /2\/3 已交付/);
  assert.match(await home.innerText(), /下一步 #3/);
  assert.doesNotMatch(await home.textContent(), /完整证据|private-worker|私有提示/);
  assert.ok(await plan.evaluate((e) => e.open));
  const longKey = 'flow.long.v1:' + topic;
  await page.evaluate(({ longKey, topic, from, roster }) => {
    const t = values['flow.team.v1:' + topic];
    values[longKey].steps = [
      { ...values[from].items[1], starter: { team: t.team, roster } },
      { id: '0'.repeat(32), text: '下一阶段' },
    ];
  }, { longKey, topic, from, roster: fingerprint(JSON.stringify(state['flow.team.v1:' + topic].members)) });
  await refresh();
  assert.match(await home.innerText(), /阶段 2 未关联/);
  assert.doesNotMatch(await home.innerText(), /交付齐全/);
  await page.evaluate(({ longKey, record }) => (values[longKey] = record), { longKey, record: state[longKey] });
  await refresh();
  assert.doesNotMatch(await home.innerText(), /计划待补齐/);
  await leads.locator('summary').click();
  assert.match(await leads.innerText(), /核对答复/);
  await width(1130);
  await leads.getByText('项目经理', { exact: true }).click();
  assert.match(await detail.innerText(), /来源目标关联知识/);
  await detail.getByText('来源批次与历史交付').click();
  assert.match(await detail.innerText(), /核对旧订单/);
  const load = () => detail.getByText(/核对已选知识/).click();
  await load();
  await detail.getByText('按分结算。').waitFor();
  await require('./theme.cjs')(page, $, () => shot('home-member'));
  await page.evaluate((k) => (values[k].items[0].state = 'expired'), facts);
  await refresh();
  assert.doesNotMatch(await detail.innerText(), /按分结算/);
  await load();
  await detail.getByText(/知识已失效/).waitFor();
  await back();
  await page.evaluate(
    (k) =>
      (values[k][1].teams = [
        { name: '协作测试组', id: 'f'.repeat(32), members: [values[k][0].key, values[k][1].key] },
      ]),
    project,
  );
  await refresh();
  await click('[data-home=teams]');
  await $('#center article')
    .filter({ hasText: '发起 · 项目经理' })
    .getByText(/共享成员/)
    .first()
    .click();
  await $('#center [data-fold^="group:"] button').filter({ hasText: '协作测试组' }).click();
  assert.match(await $('#group').inputValue(), /ffff$/);
  await click('[data-view=center]');
  await click('[data-home=goals]');
  assert.equal(await $('#center article').count(), 2);
  await $('#center').getByText('显示全部目标').click();
  assert.ok((await $('#center article').count()) > 2);
  await click('[data-view=center]');
  await click('[data-home=messages]');
  assert.equal(await $('.transfer-line').count(), 2);
  await width(310);
  await width(418);
  await $('.transfer-map').evaluate((el) => el.scrollIntoView());
  await $('.transfer-line summary').first().click();
  assert.match(await $('.transfer-line').first().innerText(), /已补充边界用例/);
  assert.equal(await $('.transfer-line').first().getByText('定位收件箱').count(), 1);
  await shot('home-transfer');
  await $('.transfer-line').first().locator('button').filter({ hasText: '来源任务' }).click();
  assert.match(await detail.innerText(), /接收任务 · 复核满减算法/);
  await detail.getByText(/接收任务 · 复核满减算法/).click();
  assert.match(await detail.innerText(), /项目任务 #2/);
  await back();
  await back();
  await page.evaluate((k) => (values[k].items[0].to[1].done = Date.now()), mail);
  await refresh();
  assert.equal(await $('.transfer-line').count(), 1);
  await $('#center').getByText('显示全部消息').click();
  assert.equal(await $('.transfer-line').count(), 2);
  await $('#query').fill('已补充边界用例');
  assert.equal(await $('.transfer-line').count(), 1);
  await click('[data-view=center]');
  assert.equal(await $('#query').inputValue(), '');
  assert.ok(await home.isVisible());
  await page.evaluate(
    ({ topic, from }) => {
      live[topic].id = 'swap';
      values[from].items[1].batch = 'swap';
    },
    { topic, from },
  );
  await refresh();
  assert.match(await home.innerText(), /回执已变化/);
  await page.evaluate((k) => (values[k].links[0].rev = 'a'.repeat(16)), portfolio);
  await refresh();
  assert.match(await home.innerText(), /原目标已移除/);
  await page.evaluate((k) => (values[k].links[0].deps = [1]), portfolio);
  await refresh();
  assert.match(await $('#warning').innerText(), /计划读取失败/);
  assert.doesNotMatch(await home.innerText(), /结算发布 · 核对优惠/);
  await page.evaluate((k) => (window.delayKey = k), portfolio);
  await click('#reload');
  await page.waitForFunction(() => !!window.deliver);
  await page.evaluate(() => {
    change('two');
    deliver();
  });
  await $('.empty-workspace').waitFor();
  assert.doesNotMatch(await $('#board').textContent(), /满减|项目经理/);
  assert.deepEqual(await calls(), []);
  assert.equal(await page.evaluate(() => calls.some((x) => x.action === 'bots-set')), false);
  console.log(
    'Workspace home, dependency drill-down, member knowledge, delivery history and handoff paths passed',
  );
};
