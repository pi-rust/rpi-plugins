const assert = require('node:assert/strict');
const fs = require('node:fs');
module.exports = async ({ page, $, click, tab, row, count, shot, project, profiles, bridge, read }) => {
  const current = () => page.evaluate((k) => values[k], project);
  const press = (name) => $('#capView').getByRole('button', { name, exact: true }).click();
  const pending = async () => $('#dashboard[aria-busy=false]').waitFor();
  const saved = async () => {
    await $('#deskNotice')
      .filter({ hasText: /已保存。请在 Bots/ })
      .waitFor();
    await pending();
  };
  const open = async () => {
    await $('#capView summary').getByText('团队模板与能力匹配', { exact: true }).click();
    await $('#capTemplate').waitFor();
    await pending();
  };
  const plans = await count('plan');
  await tab('caps');
  await $('#capBot').waitFor();
  assert.equal(await $('#capName').inputValue(), profiles[0].name);
  await press('读取本机模型');
  await $('#capView').getByText('本机列表缺失').waitFor();
  await $('#capModel').selectOption({ label: 'fixture / builder' });
  await $('#capView').getByText('本机列表可选').waitFor();
  await $('#capRole').selectOption('代码评审');
  await press('填入模板职责与标签');
  await $('#capTools').selectOption('edit');
  await $('#capView summary').first().click();
  await $('#capPackage').fill('review-kit');
  await $('#capThinking').selectOption('high');
  await $('#capSkills').fill('../demo');
  await press('保存能力配置');
  await $('#deskNotice')
    .filter({ hasText: /有效的资源名称/ })
    .waitFor();
  await $('#capSkills').fill('demo, demo');
  const fixture = process.env.RPI_TEST_LIST
    ? JSON.parse(fs.readFileSync(process.env.RPI_TEST_LIST, 'utf8'))
    : {
        version: 1,
        success: true,
        operation: 'list',
        scope: 'project',
        data: {
          resources: [
            { scope: 'project', kind: 'skill', name: 'demo', installed: true, path: '/sensitive/fixture' },
          ],
        },
      };
  const inspect = async (v) => {
    await $('#capList').fill(JSON.stringify(v));
    await press('核对资源清单');
    assert.equal(await $('#capList').inputValue(), '');
  };
  await inspect({ ...fixture, scope: 'global' });
  await $('#deskNotice')
    .filter({ hasText: /无法核对/ })
    .waitFor();
  const invalid = structuredClone(fixture);
  invalid.data.resources[0].recordedDigest = 'changed';
  await inspect(invalid);
  await $('#capView').getByText('摘要异常').waitFor();
  await inspect(fixture);
  await $('#capView').getByText('清单已登记').waitFor();
  await $('#capView').getByText('清单缺失').waitFor();
  await $('#capSkills').fill('demo');
  await page.setViewportSize({ width: 410, height: 900 });
  await $('#capTools').evaluate((n) => n.scrollIntoView({ block: 'start' }));
  await shot('bot-abilities');
  await press('保存能力配置');
  await saved();
  const [owner, first] = await current();
  assert.equal(owner.tools, 'edit');
  assert.equal(owner.ability.thinking, 'high');
  assert.equal(owner.ability.pack, 'review-kit');
  assert.deepEqual(owner.ability.skills, ['demo']);
  assert.equal(owner.memory, profiles[0].memory);
  assert.deepEqual(owner.teams, profiles[0].teams);
  assert.doesNotMatch(JSON.stringify(await page.evaluate(() => values)), /sensitive|SKILL.md|recordedDigest/);
  await open();
  await press('保存项目模板');
  await $('#capTemplate option').first().filter({ hasText: '发布检查组' }).waitFor({ state: 'attached' });
  await pending();
  const template = await page.evaluate((k) => values[k], project.replace('bots.v1', 'crew.v1'));
  assert.doesNotMatch(JSON.stringify(template), /12345678-|fixture|aaaaaaaaaaaa|订单金额|review-kit/);
  await $('#capBot').selectOption('');
  await $('#capRole').selectOption('开发工程师');
  await press('填入模板职责与标签');
  assert.equal(await $('#capTools').inputValue(), 'read');
  await $('#capTools').selectOption('edit');
  await press('创建 Bot');
  await saved();
  const added = (await current())[2];
  assert.equal(added.name, '开发工程师');
  await $('#capBot').selectOption(first.key);
  await open();
  await $('#capTemplate').selectOption('交付小组');
  await press('按能力匹配');
  assert.equal(await $('#slot0').inputValue(), '');
  await press('保存为协作团队');
  await $('#deskNotice')
    .filter({ hasText: /补齐成员/ })
    .waitFor();
  await $('#capRole').selectOption('测试工程师');
  await press('填入模板职责与标签');
  await $('#capTools').selectOption('read');
  await press('保存能力配置');
  await saved();
  await tab('goals');
  await click('#newGoal');
  await $('#destination').selectOption(owner.key + ':edit');
  await $('#goalText').fill('实现退款接口并测试边界');
  await click('#saveGoal');
  await pending();
  await row('实现退款接口并测试边界').getByText('匹配协作团队').click();
  await $('#slot0').waitFor();
  await pending();
  assert.equal(await $('#capTask').inputValue(), '实现退款接口并测试边界');
  assert.equal(await $('#capTemplate').inputValue(), '发布检查组');
  await $('#capTemplate').selectOption('交付小组');
  await press('按能力匹配');
  assert.equal(await $('#slot0').inputValue(), added.key);
  assert.equal(await $('#slot1').inputValue(), first.key);
  assert.equal(await $('#slot2').inputValue(), owner.key);
  await $('#slot1').selectOption(owner.key);
  await press('保存为协作团队');
  await $('#deskNotice')
    .filter({ hasText: /避免重复/ })
    .waitFor();
  await $('#slot1').selectOption(first.key);
  await $('#capTemplate').evaluate((n) => n.scrollIntoView({ block: 'start' }));
  await require('./theme.cjs')(page, $, () => shot('team-match'));
  await press('保存为协作团队');
  await saved();
  const result = await current();
  assert.deepEqual(result[0].teams.at(-1).members, [added.key, first.key, owner.key]);
  assert.equal(result[0].teams.at(-1).room, undefined);
  await open();
  await press('删除模板');
  await press('确认删除模板');
  await pending();
  assert.equal(await $('#capTemplate option').count(), 6);
  await page.evaluate((k) => (values[k][0].purpose = '外部更新'), project);
  await press('保存能力配置');
  await $('#deskNotice')
    .filter({ hasText: /成员配置已更新/ })
    .waitFor();
  assert.equal((await current())[0].purpose, '外部更新');
  await page.evaluate(() => switchProject('other'));
  await $('#deskRows')
    .getByText(/请在 Bots/)
    .waitFor();
  await tab('caps');
  assert.equal(await $('#capName').inputValue(), '');
  assert.equal(await $('#capPackage').inputValue(), '');
  await $('#capRole').selectOption('项目经理');
  await press('填入模板职责与标签');
  await press('创建 Bot');
  await saved();
  assert.equal(await $('#capName').inputValue(), '项目经理');
  assert.equal(await $('#capModel').inputValue(), '');
  await tab('people');
  await row('项目经理').getByText('配置能力').click();
  assert.equal(await $('#capRole').inputValue(), '项目经理');
  await page.setViewportSize({ width: 310, height: 700 });
  assert.ok(await $('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
  assert.equal(await count('plan'), plans);
  assert.equal(await count('flow-start'), 0);
  // Mount the unmodified Bots entry and verify the actual plan at its host boundary.
  const other = await page.context().browser().newPage();
  other.setDefaultTimeout(4500);
  try {
    await other.setContent('<body></body>');
    await other.addScriptTag({ content: bridge });
    await other.evaluate(
      ({ html, project, result }) => {
        window.webkit = {
          messageHandlers: {
            workInspectorPanel: {
              postMessage(raw) {
                if (raw === 'ready') return;
                const { action, id, arguments: args } = JSON.parse(raw);
                let value;
                if (action === 'workspace')
                  value = {
                    value: {
                      connected: true,
                      local: true,
                      nodeId: 'local',
                      project: { id: 'one', name: '订单服务' },
                    },
                  };
                if (action === 'bots-get')
                  value = args.key === project ? { found: true, value: result } : { found: false };
                if (action === 'flow-state') value = null;
                if (action === 'bot-open') {
                  window.openArgs = args;
                  value = { opened: true };
                }
                if (action === 'flow-start') {
                  window.sent = args;
                  value = { id: 'fake' };
                }
                if (action === 'entries') value = { count: args.items.length };
                if (action === 'bots-set') value = { stored: true };
                workInspectorPanelReply(JSON.stringify({ id, value }));
              },
            },
          },
        };
        workInspectorPanelMount(html);
      },
      { html: read('panels/bots.html'), project, result },
    );
    const panel = other.frameLocator('iframe'),
      get = (id) => panel.locator('#' + id);
    await get('teamChoice').selectOption(result[0].teams.at(-1).id);
    await get('task').fill('验证交付方案');
    await get('teamManual').click();
    assert.deepEqual(
      await get('planned')
        .locator('.planRole')
        .evaluateAll((nodes) => nodes.map((n) => n.value)),
      [added.name, first.name, owner.name],
    );
    await get('dispatchPlan').click();
    await other.waitForFunction(() => !!window.sent);
    const { openArgs, sent } = await other.evaluate(() => ({ openArgs, sent }));
    assert.deepEqual(openArgs, {
      key: owner.key,
      model: owner.model,
      title: 'Bot · ' + owner.name,
      tools: 'edit',
    });
    assert.equal(sent.tasks[2].model.id, 'builder');
    assert.deepEqual(
      sent.tasks.map((t) => t.tools),
      ['read', 'read', 'read'],
    );
    assert.doesNotMatch(JSON.stringify(sent), /review-kit|thinking|demo|12345678-|订单金额/);
  } finally {
    await other.close();
  }
  console.log(
    'Profile settings, native list checks, scoped team templates, matching, stale writes and project isolation passed',
  );
};
