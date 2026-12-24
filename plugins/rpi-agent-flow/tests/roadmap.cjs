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
  queue,
  source,
  team,
  facts,
  values,
  read,
  manifest,
  component,
}) => {
  const html = read('panels/roadmap.html');
  assert.equal(manifest.contributions.find((c) => c.id === 'roadmap-open').action.target, 'roadmap');
  assert.equal(component.panels.find((c) => c.id === 'roadmap').entry, 'roadmap.html');
  assert.ok(Buffer.byteLength(html) < 65536);
  const key = 'flow.long.v1:' + source,
    fixture = structuredClone(values);
  fixture[queue].items = [];
  fixture[facts].items.push({ state: 'pending', text: '待审核内容', rev: 'f'.repeat(32) });
  const record = (k) => getPage().evaluate((k) => values[k], k),
    idle = () => $('#planPage[aria-busy=false]').waitFor();
  const press = async (name) => {
    await $('#planPage').getByRole('button', { name, exact: true }).first().click();
    await idle();
  };
  const info = (re) => $('#longState').filter({ hasText: re }).waitFor();
  const load = async (data) => {
    await mount(data, html);
    await $('#longSource').selectOption(source);
    await idle();
  };
  const answer = ['实现退款校验并验证分币精度', '审查边界与重试行为', '交付升级文档并核对示例'];
  await load(fixture);
  await press('新建阶段计划');
  await $('#target').fill('完成退款模块的交付和验收，覆盖部分退款与重复请求。');
  await $('#context summary').click();
  assert.equal(await $('#facts input').count(), 1);
  await $('#facts input').check();
  await getPage().evaluate(() => (window.answer = [{ action: 'run' }]));
  await press('请求生成阶段计划');
  await info(/格式异常/);
  assert.equal(await count('bots-set'), 0);
  await getPage().evaluate((a) => (window.answer = a), answer);
  await press('请求生成阶段计划');
  await info(/草稿已生成/);
  assert.equal(await $('#stages article').count(), 3);
  const plan = await getPage().evaluate(() => calls.filter((c) => c.action === 'plan').at(-1).args);
  assert.deepEqual(Object.keys(plan).sort(), ['model', 'prompt']);
  assert.match(plan.prompt, /金额以分/);
  assert.doesNotMatch(plan.prompt, /个人记忆|待审核内容|agent_flow/);
  assert.ok(Buffer.byteLength(plan.prompt) <= 4096);
  await getPage().evaluate((k) => (values[k].items[0].state = 'expired'), facts);
  await press('确认并加入首阶段');
  await info(/知识已变/);
  assert.equal(await count('bots-set'), 0);
  await getPage().evaluate((k) => (values[k].items[0].state = 'active'), facts);
  await press('确认重新生成并替换草稿');
  await info(/草稿已生成/);
  await $('#context summary').click();
  await getPage().setViewportSize({ width: 420, height: 1260 });
  await $('body').evaluate(() => window.scrollTo(0, 0));
  await shot('bot-roadmap');
  await press('确认并加入首阶段');
  await info(/已加入首阶段/);
  const r = await record(key);
  assert.equal(r.steps.length, 1);
  assert.equal(r.roadmap.length, 2);
  assert.equal((await record(queue)).items.length, 1);
  assert.equal(r.steps[0].route.id, 'agent-flow/verify');
  assert.doesNotMatch(JSON.stringify(r), /个人记忆|金额以分|待审核内容/);
  assert.equal(await count('flow-start'), 0);
  assert.equal(await count('bot-open'), 0);
  await mount();
  await tab('events');
  await select('scope', source);
  await click('#startEvents');
  await $('#suggestions')
    .filter({ hasText: /里程碑指定/ })
    .waitFor();
  await click('#suggestions article button');
  await click('#preview');
  await $('#review').waitFor();
  await tab('editor');
  await select('templates', 'agent-flow/audit');
  await click('#apply');
  await tab('execute');
  await click('#preview');
  await notice(/指定的工作流/);
  await getPage().evaluate((q) => (values[q].items[0].route.version = 99), queue);
  await tab('events');
  await click('#startEvents');
  await $('#suggestions')
    .filter({ hasText: /重新关联/ })
    .waitFor();
  assert.equal(await $('#suggestions button').count(), 0);
  await load();
  await $('#track details summary').click();
  await $('#track select').selectOption('agent-flow/verify');
  await getPage().clock.fastForward(10200);
  await idle();
  assert.equal(await $('#track select').inputValue(), 'agent-flow/verify');
  await press('确认关联');
  assert.equal((await record(queue)).items[0].route.version, 1);
  await mount();
  await tab('events');
  await select('scope', source);
  await click('#startEvents');
  await click('#suggestions article button');
  await click('#preview');
  await click('#launch');
  assert.equal(await count('flow-start'), 1);
  const live = await getPage().evaluate(() => window.live);
  await load();
  await getPage().evaluate(
    ({ live }) => {
      window.live = live;
      live.workers.forEach((w) => {
        w.state = 'done';
        w.text = '已有核对证据。';
      });
      window.answer = {
        summary: '部分达成，缺少重复退款的回归证据。',
        tasks: [{ role: '测试', task: '补充重复请求用例' }],
      };
    },
    { live },
  );
  await press('关联来源对话');
  await $('#longBudget').selectOption('2');
  await press('授权自动复盘');
  await $('#nextStep').waitFor();
  await idle();
  const review = await getPage().evaluate(() => calls.find((c) => c.action === 'plan').args.prompt);
  assert.match(review, /审查边界/);
  assert.doesNotMatch(review, /金额以分|个人记忆/);
  assert.match(await $('#track').innerText(), /1\/3 已交付/);
  assert.match(await $('#longBody').innerText(), /剩余 1 轮/);
  await press('暂停自动复盘');
  await press('采用原计划正文');
  assert.equal(await $('#nextStep').inputValue(), answer[1]);
  await require('./theme.cjs')(getPage(), $, () => shot('roadmap-review'));
  await $('#nextStep').fill('审查边界，补充重复退款的回归证据。');
  await press('确认加入下一里程碑');
  await info(/已加入下一/);
  const next = await record(key);
  assert.equal(next.steps.length, 2);
  assert.equal(next.roadmap.length, 1);
  assert.equal(next.calls, 1);
  assert.equal((await record(queue)).items[1].route.id, 'agent-flow/audit');
  assert.equal(await count('flow-start'), 0);
  await load();
  assert.equal(await $('#longBudget').inputValue(), '1');
  assert.equal(await count('plan'), 0);
  await press('调整后续计划');
  await $('#stages textarea').fill('发布升级文档');
  await press('保存后续计划');
  assert.equal((await record(key)).roadmap[0].text, '发布升级文档');
  await press('调整后续计划');
  await getPage().evaluate((a) => {
    window.hold = 'plan';
    window.answer = a;
  }, answer);
  await $('#generate').click();
  await getPage().waitForFunction(() => !!window.release);
  await $('#stop').click();
  await getPage().evaluate(() => release());
  await idle();
  assert.equal(await $('#stages textarea').inputValue(), '发布升级文档');
  await getPage().evaluate(() => {
    window.release = null;
  });
  await $('#generate').click();
  await getPage().waitForFunction(() => !!window.release);
  await getPage().evaluate(() => {
    change('other');
    release();
  });
  await $('#result')
    .filter({ hasText: /创建成员/ })
    .waitFor();
  assert.equal(await $('#target').inputValue(), '');
  assert.equal(await $('#stages textarea').count(), 0);
  const manual = structuredClone(fixture);
  delete manual[project][0].model;
  await load(manual);
  await press('新建阶段计划');
  assert.ok(await $('#generate').isDisabled());
  await $('#target').fill('无模型，手动规划');
  await press('＋ 手动添加');
  await $('#stages textarea').fill('核对文档中的接口参数');
  await getPage().evaluate(() => (window.loseFirst = true));
  await press('确认并加入首阶段');
  await info(/入队未确认/);
  await load();
  assert.equal((await record(queue)).items.length, 1);
  assert.equal((await record(key)).steps[0].id, (await record(queue)).items[0].id);
  await getPage().clock.fastForward(21000);
  await idle();
  assert.equal(await count('plan'), 0);
  assert.equal(await count('bots-set'), 0);
  await getPage().setViewportSize({ width: 310, height: 710 });
  assert.ok(await $('body').evaluate((el) => el.scrollWidth <= el.clientWidth));
  await getPage().evaluate((k) => (values[k].roadmap = [{ text: '非法', route: null }]), key);
  await press('刷新进度');
  await info(/记录异常/);
  assert.equal(await $('#track').textContent(), '');
  console.log(
    'Roadmap draft, approved knowledge, workflow pinning, delivery review, handoff and cancellation passed',
  );
};
