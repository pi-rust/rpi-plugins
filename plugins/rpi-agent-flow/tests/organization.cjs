const assert = require('node:assert/strict');
module.exports = async ({ page, $, click, tab, count, shot, project, profiles, topic, a, b }) => {
  const dev = '1'.repeat(32),
    alt = '2'.repeat(32),
    qa = '3'.repeat(32),
    pm = '4'.repeat(32),
    ops = '5'.repeat(32),
    manager = '6'.repeat(32),
    primary = '7'.repeat(32),
    backup = '8'.repeat(32),
    crew = project.replace('bots.v1', 'crew.v1'),
    ability = (role, tags = []) => ({
      role,
      tags,
      scope: 'project',
      skills: ['demo'],
      pack: 'shared-kit',
      thinking: 'high',
    }),
    bot = (key, name, role, tools, tags) => ({
      key,
      name,
      purpose: role,
      tools,
      ability: ability(role, tags),
    }),
    owner = {
      ...profiles[0],
      name: '研发负责人',
      tools: 'edit',
      ability: ability('代码评审'),
      teams: [
        { id: primary, name: '订单开发组', members: [dev, b, a] },
        { id: backup, name: '验收组', members: [alt, qa, a] },
      ],
    },
    bots = [
      owner,
      bot(b, '订单测试', '测试工程师', 'read', ['订单']),
      bot(dev, '订单开发', '开发工程师', 'edit', ['订单']),
      bot(alt, '支付开发', '开发工程师', 'edit', ['支付']),
      bot(qa, '交易测试', '测试工程师', 'read', ['支付']),
      bot(pm, '产品策划', '产品经理', 'none', ['用户']),
      bot(ops, '活动运营', '运营专员', 'none', ['运营']),
      bot(manager, '发版协调', '项目经理', 'read', ['协调']),
    ];
  const source = topic.replace(':read', ':edit'),
    main = a + ':edit',
    receipt = 'flow.team.v1:' + source;
  const data = {
    [project]: bots,
    [receipt]: { team: primary, batch: 'work', members: [dev, b, a] },
    ['flow.team.v1:' + main]: { team: backup, batch: 'older', members: [alt, qa, a] },
    [crew]: [
      {
        name: '运营发布',
        slots: [
          { role: '产品经理', tags: [], tools: 'none' },
          { role: '运营专员', tags: [], tools: 'none' },
        ],
      },
    ],
  };
  const readings = {
    live: {
      [source]: {
        id: 'work',
        goal: '订单核验',
        workers: [
          { role: '订单开发', state: 'running', attempt: 1 },
          { role: '订单测试', state: 'approval', attempt: 1 },
          { role: '研发负责人', state: 'done', attempt: 1 },
        ],
      },
    },
    history: { [main]: [{ id: 'older', total: 3, done: 3, waiting: 0, updated: 1000 }] },
  };
  const idle = () => $('#dashboard[aria-busy=false]').waitFor(),
    press = async (name, scope = '#org') => {
      await $(scope).getByRole('button', { name, exact: true }).click();
      await idle();
    },
    notice = (re) => $('#deskNotice').filter({ hasText: re }).waitFor(),
    set = async (width, height = 960) => {
      await page.setViewportSize({ width, height });
      assert.ok(await $('body').evaluate((el) => el.scrollWidth <= innerWidth), `overflow ${width}`);
    },
    saved = () => page.evaluate((k) => values[k], project),
    writes = await count('bots-set'),
    plans = await count('plan');
  await page.evaluate(
    ({ data, readings }) => {
      window.orgFixture = readings;
      Object.assign(values, data);
      switchProject('one');
    },
    { data, readings },
  );
  await $('#deskMeta').filter({ hasText: /关联/ }).waitFor();
  await idle();
  await tab('teams');
  await idle();
  assert.equal(await $('#orgScene option').count(), 6);
  await $('#orgTask').fill('订单');
  assert.match(await $('#org .orgSlot').first().innerText(), /订单开发/);
  await $('#orgOwner').selectOption(b);
  assert.match(await $('#org').innerText(), /发起人权限不足/);
  await $('#orgOwner').selectOption(a);
  await press('核对团队运行');
  await notice(/已核对团队回执/);
  assert.match(await $('#org .orgSlot').first().innerText(), /支付开发/);
  assert.match(await $('#org').innerText(), /当前 1 份 · 历史 1 份 · 未知 0 份/);
  assert.match(await $('#org .orgSlot').first().innerText(), /可替补 · 订单开发/);
  assert.match(await $('#deskRows').innerText(), /当前交付 1\/3/);
  assert.match(await $('#deskRows').innerText(), /待协调 1 项/);
  assert.match(await $('#deskRows').innerText(), /历史整批交付/);
  assert.match(await $('#deskRows').innerText(), /同时参与/);
  await $('#deskRows summary').first().click();
  assert.match(await $('#deskRows').innerText(), /待审批/);
  await set(310);
  await $('#deskRows').evaluate((e) => e.scrollIntoView());
  await shot('org-teams');
  await $('#orgMatrix summary').click();
  assert.equal(await $('.orgMember').count(), 8);
  assert.match(await $('#orgMatrix').innerText(), /shared-kit/);
  assert.match(await $('#orgMatrix').innerText(), /参与历史交付/);
  assert.doesNotMatch(
    await $('#org').textContent(),
    /订单金额以分为单位|报告附文件位置|private-session|12345678-/,
  );
  await set(960, 940);
  await $('#orgMatrix').evaluate((e) => e.scrollIntoView());
  await require('./theme.cjs')(page, $, () => shot('org-matrix'));
  await $('#orgMatrix summary').click();
  await set(402, 970);
  await $('#org').evaluate((e) => e.scrollIntoView());
  await shot('org-match');
  await press('按场景组队');
  await $('#slot0').waitFor();
  await idle();
  assert.equal(await $('#capTask').inputValue(), '订单');
  assert.equal(await $('#slot0').inputValue(), alt);
  assert.equal(await count('bots-set'), writes);
  await page.evaluate((s) => orgFixture.live[s].workers.forEach((w) => (w.state = 'done')), source);
  await press('保存为协作团队', '#capView');
  await notice(/负载已变化/);
  assert.equal(await count('bots-set'), writes);
  await press('结合负载推荐', '#capView');
  assert.equal(await $('#slot0').inputValue(), dev);
  await $('#capTemplate').selectOption('运营发布');
  await press('按能力匹配', '#capView');
  assert.equal(await $('#slot0').inputValue(), pm);
  assert.equal(await $('#slot1').inputValue(), ops);
  assert.equal(await $('#slot2').inputValue(), manager);
  await $('#capTemplate').selectOption({ label: '运营发布 · 项目模板' });
  await press('按能力匹配', '#capView');
  assert.equal(await $('#slot2').count(), 0);
  await $('#capTemplate').selectOption('运营发布');
  await press('结合负载推荐', '#capView');
  await press('保存为协作团队', '#capView');
  await notice(/已保存/);
  const result = await saved();
  assert.deepEqual(result[0].teams.at(-1).members, [pm, ops, manager]);
  assert.deepEqual(result[0].teams.slice(0, 2), owner.teams);
  assert.deepEqual(result.slice(1), bots.slice(1));
  assert.equal(await count('bots-set'), writes + 1);
  await tab('teams');
  await idle();
  await page.evaluate((k) => values[k].members.reverse(), receipt);
  await press('核对团队运行');
  assert.match(await $('#org').innerText(), /未知 1 份/);
  await page.evaluate((k) => {
    values[k].members.reverse();
    window.hold = true;
    window.finish = null;
  }, receipt);
  await $('#org').getByText('核对团队运行').click();
  await page.waitForFunction(() => !!window.finish);
  await page.evaluate(() => {
    window.hold = false;
    switchProject('empty');
    finish();
  });
  await $('#deskRows')
    .getByText(/请在 Bots/)
    .waitFor();
  assert.equal(await $('#org').textContent(), '');
  assert.equal(await count('plan'), plans);
  assert.equal(await count('flow-start'), 0);
  assert.equal(await count('bots-set'), writes + 1);
  console.log(
    'Organization, scenario rosters, matrix, verified workload, stale writes and legacy template collisions passed',
  );
};
