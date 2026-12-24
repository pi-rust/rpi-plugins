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
  second,
  third,
  both,
  work,
  assess,
  key,
  read,
}) => {
  const html = read('panels/inbox.html'),
    archiveKey = project.replace('bots.v1', 'project-reports.v1'),
    idle = () => $('#insights[aria-busy=false]').waitFor(),
    click = async (id) => {
      await $('#' + id).click();
      await idle();
    },
    tab = (id) => $(`[data-report=${id}]`).click(),
    body = () => $('#reportBody'),
    data = structuredClone(both),
    notice = (re) => $('#result').filter({ hasText: re }).waitFor(),
    record = (k) => getPage().evaluate((k) => values[k], k);
  data[key].notes.push(
    { text: '上个月的决定', at: Date.parse('2026-12-28T15:59:59Z') },
    { text: '七天范围内第一条', at: Date.parse('2026-12-28T16:00:00Z') },
  );
  data['flow.goals.v1:' + third].items[0].due = Date.parse('2027-01-01T00:00:00Z');
  const batches = structuredClone({ [source]: work, [second]: assess });
  Object.assign(batches[source].workers[0], { start: 0, end: 1042 });
  Object.assign(batches[source].workers[1], { start: 100, end: 90 });
  batches[second].workers[1].state = 'approval';
  async function open(values, active = batches) {
    await mount(values, html);
    await getPage().evaluate((m) => (window.bySource = m), active);
    assert.equal(await count('flow-state'), 0);
    await click('showReport');
  }
  await require('./project-lead.cjs')({
    getPage,
    $,
    open,
    data,
    batches,
    source,
    second,
    third,
    project,
    key,
    count,
    idle,
    click,
    notice,
    record,
    shot,
  });
  await open(data);
  const page = getPage();
  await page.setViewportSize({ width: 310, height: 780 });
  assert.match(await $('#health').innerText(), /33%/);
  assert.equal(await $('[data-count=approval] strong').innerText(), '1');
  assert.equal(await $('[data-count=late] strong').innerText(), '1');
  assert.equal(await $('[data-count=waiting] strong').innerText(), '1');
  assert.match(await body().innerText(), /用时 1042 ms/);
  assert.match(await body().innerText(), /暂无完整区间/);
  assert.doesNotMatch(await $('#insights').textContent(), /private-session|原始报告|个人记忆/);
  await $('[data-count=approval]').click();
  assert.equal(await $('#evidence article').count(), 1);
  assert.match(await $('#evidence').innerText(), /qa02/);
  await $('#reportBody .event .jump').first().click();
  assert.ok(
    await $('#evidence article')
      .first()
      .evaluate((el) => document.activeElement === el),
  );
  assert.match(await body().innerText(), /关联里程碑/);
  await page.setViewportSize({ width: 412, height: 1040 });
  await body().evaluate((el) => el.scrollIntoView());
  await shot('project-timeline');
  await page.setViewportSize({ width: 310, height: 780 });
  await tab('workload');
  assert.match(await body().innerText(), /占用 1 \/ 2/);
  assert.match(await body().innerText(), /独立验收组/);
  await $('#insights').evaluate(() => scrollTo(0, 0));
  await shot('project-load');
  await $('#reportBody .jump').first().click();
  assert.equal(await $('#evidence article').count(), 3);
  assert.ok(
    await $('#evidence article')
      .first()
      .evaluate((el) => document.activeElement === el),
  );
  await tab('week');
  const sheet = $('#reportBody textarea');
  const week = await sheet.inputValue();
  assert.match(week, /2026-12-29 至 2027-01-04/);
  assert.doesNotMatch(week, /上个月的决定|private-session|原始报告|个人记忆/);
  assert.match(week, /七天范围内第一条/);
  assert.match(week, /前置|先核对/);
  await body().getByText('全选文本').click();
  assert.ok(
    await sheet.evaluate(
      (el) => el.readOnly && el.selectionStart === 0 && el.selectionEnd === el.value.length,
    ),
  );
  assert.ok(await $('body').evaluate((el) => el.scrollWidth <= innerWidth));
  await page.setViewportSize({ width: 408, height: 940 });
  await sheet.evaluate((el) => {
    el.blur();
    el.scrollTop = 0;
  });
  await $('#insights').evaluate(() => scrollTo(0, 0));
  await shot('project-week');
  await tab('archive');
  await body()
    .getByText(/仅在关联任务/)
    .waitFor();
  assert.equal(await count('bots-set'), 0);
  await page.evaluate(
    ({ second, third }) => {
      bySource[second].workers[1].state = 'done';
      const doc = values['flow.goals.v1:' + third].items[0];
      doc.batch = 'doc03';
      bySource[third] = {
        id: 'doc03',
        goal: doc.text,
        workers: [{ role: '发布', state: 'done', attempt: 1, session: 'private', text: '私人交付内容' }],
      };
    },
    { second, third },
  );
  await click('readReport');
  const save = () => body().getByText('确认归档', { exact: true }).click();
  await body().getByText('确认归档', { exact: true }).waitFor();
  assert.match(await $('#health').innerText(), /100%/);
  await page.evaluate((s) => bySource[s].workers[0].attempt++, source);
  await save();
  await idle();
  await notice(/交付已变化/);
  assert.equal(await count('bots-set'), 0);
  await click('readReport');
  await body().getByText('确认归档', { exact: true }).waitFor();
  await page.evaluate(({ k, project }) => (values[k] = { project, items: [] }), { k: archiveKey, project });
  await save();
  await idle();
  await notice(/其他窗口/);
  assert.equal(await count('bots-set'), 0);
  await click('readReport');
  await save();
  await idle();
  await notice(/归档已更新/);
  const saved = await record(archiveKey);
  assert.equal(saved.items.length, 1);
  assert.equal(saved.items[0].rows.length, 3);
  assert.doesNotMatch(JSON.stringify(saved), /private|原始报告|个人记忆|私人交付内容|已核对覆盖范围/);
  assert.deepEqual(await record(key), data[key]);
  assert.equal(await count('bots-set'), 1);
  await body().getByText('本次交付已归档。').waitFor();
  await body().locator('summary').first().click();
  await shot('project-archive');
  await $('#backMail').click();
  assert.ok(await $('#mail').isVisible());
  assert.equal(await body().textContent(), '');
  await page.evaluate((k) => delete values[k], key);
  await click('showReport');
  await tab('archive');
  await body().locator('summary').first().click();
  assert.match(await body().locator('textarea').inputValue(), /qa02/);
  await body().getByText('移除此摘要', { exact: true }).click();
  assert.equal((await record(archiveKey)).items.length, 1);
  await body().getByText('确认移除此摘要').click();
  await idle();
  assert.deepEqual((await record(archiveKey)).items, []);
  for (const name of ['plan', 'flow-start', 'bot-open', 'watch-notify', 'draft'])
    assert.equal(await count(name), 0);
  await open(data);
  const detached = getPage();
  await detached.evaluate(() => (window.unlinked = true));
  await click('readReport');
  assert.ok(await $('#evidence').getByText('关联来源对话', { exact: true }).first().isVisible());
  assert.equal(await count('bot-open'), 0);
  await detached.evaluate(() => (window.unlinked = false));
  await $('#evidence').getByText('关联来源对话', { exact: true }).first().click();
  await idle();
  assert.equal(await count('bot-open'), 1);
  assert.match(await $('#health').innerText(), /33%/);
  await detached.evaluate((s) => {
    bySource[s].workers.push({ role: '额外成员', attempt: 1, state: 'done', text: '已完成' });
  }, source);
  await click('readReport');
  await tab('workload');
  assert.doesNotMatch(await body().innerText(), /交付小组/);
  assert.match(await $('#evidence').innerText(), /团队名单或岗位已变化/);
  await detached.evaluate((s) => {
    bySource[s].workers.pop();
    values['flow.team.v1:' + s].members.reverse();
  }, source);
  await click('readReport');
  await tab('workload');
  assert.doesNotMatch(await body().innerText(), /交付小组/);
  await detached.evaluate(() => (window.hold = 'flow-state'));
  await $('#readReport').click();
  await detached.waitForFunction(() => !!window.release);
  await $('#backMail').click();
  await detached.evaluate(() => release());
  assert.equal(await $('#health').textContent(), '');
  assert.ok(await $('#mail').isVisible());
  await open(data);
  const next = getPage();
  await next.evaluate(() => (window.hold = 'flow-state'));
  await $('#readReport').click();
  await next.waitForFunction(() => !!window.release);
  await next.evaluate(() => {
    change('another');
    release();
  });
  await $('#mail').waitFor();
  assert.ok(await $('#insights').isHidden());
  assert.doesNotMatch(await $('body').textContent(), /退款项目|订单分币/);
  console.log(
    'Project metrics, team attribution, weekly boundaries, copy selection, stale archive, history and isolation passed',
  );
};
