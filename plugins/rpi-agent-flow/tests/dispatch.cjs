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
  values,
  team,
  a,
  b,
}) => {
  const domain = structuredClone(values);
  for (const [i, bot] of domain[project].entries()) {
    bot.name = '成员' + i;
    bot.purpose = '记录材料';
    bot.ability = { role: '', tags: ['订单'], skills: [], scope: 'project', thinking: '' };
  }
  await mount(domain);
  await select('templates', 'agent-flow/verify');
  await click('#apply');
  await tab('execute');
  await select('scope', source);
  await click('#staffing summary');
  await click('#compareTeams');
  assert.match(await $('#ranking').innerText(), /匹配 0\/2 步/);
  assert.doesNotMatch(await $('#ranking').innerText(), /优先核对|未见占用/);
  assert.match(await $('#ranking').innerText(), /暂无团队回执/);
  const fixture = structuredClone(values),
    bots = fixture[project];
  const alternate = '6'.repeat(32),
    dev = '7'.repeat(32),
    review = '8'.repeat(32);
  const ability = (role, tags) => ({ role, tags, skills: [], scope: 'project', thinking: '' });
  bots[0].ability = ability('开发工程师', ['订单']);
  bots[1].ability = ability('测试工程师', ['回归']);
  bots.push(
    { name: '支付成员', key: dev, tools: 'edit', purpose: bots[0].purpose, ability: bots[0].ability },
    { name: '质量成员', key: review, tools: 'read', purpose: bots[1].purpose, ability: bots[1].ability },
  );
  bots[0].teams.push({ name: '备援小组', id: alternate, members: [dev, review] });
  const key = 'flow.team.v1:' + source;
  fixture[key] = { team, batch: 'working', members: [a, b] };
  await mount(fixture);
  const page = getPage();
  await select('templates', 'agent-flow/verify');
  await click('#apply');
  await tab('execute');
  await select('scope', source);
  assert.equal(await count('flow-state'), 0);
  await page.evaluate(() => {
    window.live = {
      id: 'working',
      workers: [
        { state: 'running', role: '交付负责人' },
        { state: 'approval', role: '独立评审' },
      ],
    };
  });
  await click('#staffing summary');
  await click('#compareTeams');
  const first = () => $('#ranking article').first().innerText();
  assert.match(await first(), /备援小组/);
  assert.match(await $('#ranking').innerText(), /占用 2 项/);
  assert.match(await $('#ranking').innerText(), /可替补/);
  assert.equal(await $('#team').inputValue(), '');
  await page.setViewportSize({ width: 410, height: 1010 });
  await $('#staffing').evaluate((e) => e.scrollIntoView());
  await shot('bot-dispatch');
  await page.evaluate(() => live.workers.forEach((w) => (w.state = 'done')));
  await click('#ranking article:first-of-type button');
  await notice(/负载已变化/);
  assert.equal(await $('#team').inputValue(), '');
  await page.evaluate(() => {
    window.live = null;
    window.historyList = [{ id: 'working', total: 2, done: 2 }];
  });
  await click('#compareTeams');
  assert.match(await first(), /交付小组/);
  assert.match(await first(), /参与历史交付/);
  assert.match(await first(), /负载未知/);
  assert.doesNotMatch(await first(), /未见占用/);
  await $('#needs select').last().selectOption('read');
  assert.equal(await $('#ranking article').count(), 0);
  await click('#compareTeams');
  assert.match(await first(), /备援小组/);
  assert.match(await $('#ranking article').last().innerText(), /权限不足/);
  assert.equal(await $('#ranking article').last().locator('button').count(), 0);
  await click('#ranking article:first-of-type button');
  assert.equal(await $('#team').inputValue(), alternate);
  assert.deepEqual(await $('#assign select').evaluateAll((v) => v.map((x) => x.value)), ['read', 'read']);
  await click('#preview');
  assert.match(await $('#detail').innerText(), /支付成员/);
  await page.evaluate(() => (window.unlinked = true));
  await click('#compareTeams');
  assert.match(await $('#ranking').innerText(), /1 份未知/);
  await page.evaluate((k) => {
    window.unlinked = false;
    values[k].members.reverse();
  }, key);
  await click('#compareTeams');
  assert.match(await $('#ranking').innerText(), /1 份未知/);
  await page.evaluate((k) => {
    values[k].members.reverse();
    window.hold = 'flow-state';
  }, key);
  await $('#compareTeams').click();
  await page.waitForFunction(() => !!window.release);
  await page.evaluate(() => {
    change('other');
    release();
  });
  await $('#editor').waitFor();
  assert.equal(await $('#ranking').textContent(), '');
  for (const id of ['flow-start', 'bots-set', 'bot-open', 'plan', 'flow-control'])
    assert.equal(await count(id), 0);
  console.log(
    'Team load, alternate rosters, history, tool gaps, late response and read-only comparison passed',
  );
};
