// Continue the enhanced Bots fixture after loading two saved profiles.
const assert = require('node:assert/strict');
module.exports = async ({ page, frame, $, click, switchProject, shot, root, bridge }) => {
  const notice = (pattern) => $('#notice').filter({ hasText: pattern }).waitFor();
  const teamName = '发布检查组';
  const room = '4cec0102-7551-4b6e-be1e-fd791cda69d7';
  const first = () => $('.person').first().click();
  const last = () => $('.person').last().click();
  const profiles = () => page.evaluate(() => Object.values(values)[0]);
  await click('#edit');
  await $('#name').fill('测试设计');
  await click('#save');
  await $('#job').waitFor();
  const [a, b] = await profiles();
  const addMember = (id) => $('#teamAdd').selectOption(id);
  const choose = (id) => $('#teamChoice').selectOption(id);
  const planCount = () => page.evaluate(() => plans.length);
  const counts = await page.evaluate(() => ({ plans: plans.length, requests: requests.length }));
  await first();
  await click('#edit');
  await click('#models');
  await $('#model').selectOption({ label: 'fixture / reviewer' });
  await $('#tools').selectOption('read');
  await click('#save');
  await $('#job').waitFor();
  await last();
  await $('#task').fill('检查订单折扣和边界用例');
  await click('#teamNew');
  await $('#teamTitle').fill(teamName);
  await click('#teamSave');
  await notice(/2–8 位有效成员/);
  await addMember(a.key);
  await $('#teamMembers').getByText('上移').last().click();
  for (const bad of [
    'https://example.invalid/invite',
    '00000000-0000-0000-0000-000000000000',
    room + '?token=invalid',
  ]) {
    await $('#teamRoom').fill(bad);
    await click('#teamSave');
    await notice(/有效的 Mess 房间 UUID/);
    assert.equal((await profiles())[1].teams, undefined);
  }
  await $('#teamRoom').fill(room.toUpperCase());
  await click('#teamSave');
  await notice(/已保存团队/);
  const team = (await profiles())[1].teams[0];
  assert.deepEqual(team, { id: team.id, name: teamName, members: [a.key, b.key], room });
  assert.equal(await $('#teamChoice').inputValue(), team.id);
  assert.equal(await $('#task').inputValue(), '检查订单折扣和边界用例');
  await click('#teamNew');
  await $('#teamTitle').fill(teamName);
  await addMember(a.key);
  await click('#teamSave');
  await notice(/已有同名团队/);
  await click('#teamCancel');
  await click('#teamManual');
  await $('#planBox').waitFor();
  assert.equal(await page.evaluate(() => requests.length), counts.requests);
  assert.equal(await planCount(), counts.plans);
  assert.equal(await $('#planned textarea').first().inputValue(), a.purpose);
  assert.equal(await $('#planned .planRole[readonly]').count(), 2);
  assert.deepEqual(
    await $('#planned select').evaluateAll((nodes) => nodes.map((n) => [...n.options].map((o) => o.value))),
    [
      ['read', 'none'],
      ['read', 'none', 'edit'],
    ],
  );
  assert.equal(await $('#planned .includeContext:checked').count(), 0);
  await click('#discardPlan');
  await first();
  await click('#edit');
  await $('#name').fill('代码检查员');
  await click('#save');
  await $('#job').waitFor();
  await last();
  await $('#teamRoster').getByText('#1 代码检查员').waitFor();
  await switchProject('teamOther');
  await $('#editor').waitFor();
  assert.equal(await $('#teamChoice option').count(), 0);
  await switchProject('project1');
  await $('#job').waitFor();
  await last();
  await choose(team.id);
  assert.equal(await $('#teamRoster strong').count(), 2);
  assert.match(await $('#roomPreset').textContent(), new RegExp(room));
  await $('#task').fill('检查订单折扣和边界用例');
  await page.setViewportSize({ width: 390, height: 780 });
  await $('#conversations').evaluate((n) => n.scrollIntoView({ block: 'start' }));
  await shot('bot-team');
  await click('#enqueue');
  await $('#goalRows').getByText('载入分工').click();
  assert.equal(await $('#teamChoice').inputValue(), team.id);
  const one = { member: 1, task: '检查折扣', deps: [] };
  const two = { member: 2, task: '复核覆盖范围', deps: [1] };
  const suggestion = (tasks) =>
    page.evaluate((ts) => (window.invalidPlan = { text: JSON.stringify({ tasks: ts }) }), tasks);
  for (const tasks of [
    [one],
    [one, one],
    [two, one],
    [one, { ...two, tools: 'edit' }],
    [one, { ...two, model: b.model }],
  ]) {
    await suggestion(tasks);
    await click('#makePlan');
    await notice(/未派发/);
    assert.equal(await $('#planBox').isVisible(), false);
  }
  await suggestion([one, two]);
  await click('#makePlan');
  await $('#planBox').waitFor();
  const request = await page.evaluate(() => requests.at(-1));
  assert.match(request.prompt, /代码检查员/);
  assert.doesNotMatch(request.prompt, /金额单位为分|报告附上文件位置|fixture|reviewer/);
  assert.deepEqual(request.model, b.model);
  assert.ok(!request.prompt.includes(room));
  await $('#planned .includeContext').first().check();
  await $('#planned select').last().selectOption('edit');
  await $('#reviewAll').check();
  await $('#planBox').evaluate((n) => n.scrollIntoView({ block: 'start' }));
  await shot('bot-team-plan');
  await page.setViewportSize({ width: 310, height: 740 });
  assert.ok(await $('body').evaluate((n) => n.scrollWidth <= n.clientWidth));
  await click('#dispatchPlan');
  await notice(/已派发/);
  const run = await page.evaluate(() => plans.at(-1));
  assert.equal(run.source, b.key + ':edit');
  assert.equal(
    await page.evaluate((src) => values['flow.goals.v1:' + src].items[0].batch, run.source),
    'active',
  );
  assert.equal(run.goal, '检查订单折扣和边界用例');
  assert.deepEqual(
    run.tasks.map((t) => [t.role, t.model.id, t.tools, t.deps]),
    [
      ['代码检查员', 'reviewer', 'read', []],
      [b.name, 'analyst', 'edit', [1]],
      ['交付复核', 'analyst', 'none', [1, 2]],
    ],
  );
  assert.match(run.tasks[0].task, /报告附上文件位置/);
  assert.doesNotMatch(JSON.stringify(run), /金额单位为分/);
  assert.equal(run.tasks[1].task, two.task);
  await require('./memory.cjs')({ page, frame, $, click, shot, run });
  await require('./groups.cjs')({ page, $, click, shot, run, room, team, root, bridge });
  await first();
  await click('#edit');
  await click('#remove');
  await click('#remove');
  await $('#job').waitFor();
  await click('#add');
  await $('#name').fill('代码检查员');
  await $('#purpose').fill('这是一个新身份');
  await click('#save');
  await $('#job').waitFor();
  await first();
  await $('#teamRoster')
    .getByText(/成员已删除/)
    .waitFor();
  await $('#task').fill('修复名单');
  await click('#teamManual');
  await notice(/有成员已删除/);
  await click('#makePlan');
  await notice(/有成员已删除/);
  assert.equal(await planCount(), counts.plans + 2);
  await click('#teamEdit');
  await $('#teamMembers').getByText('移除').first().click();
  const newKey = (await profiles())[1].key;
  assert.notEqual(newKey, a.key);
  await addMember(newKey);
  await $('#teamTitle').fill('修改后');
  await click('#teamSave');
  await notice(/已保存团队/);
  assert.deepEqual((await profiles())[0].teams[0], {
    id: team.id,
    name: '修改后',
    members: [b.key, newKey],
    room,
  });
  await click('#teamEdit');
  await click('#teamDelete');
  assert.equal((await profiles())[0].teams.length, 1);
  await click('#teamDelete');
  await notice(/已删除团队/);
  assert.equal((await profiles())[0].teams.length, 0);
  assert.equal(await $('.person').count(), 2);
};
