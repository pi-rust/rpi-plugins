// Run against an unpacked preview TAR. The real panel bridge gets a fake host
// and clock, never a model, a real workspace or a process runner.
const assert = require('node:assert/strict');
const fs = require('node:fs'),
  path = require('node:path');
const root = process.argv[3],
  read = (file) => fs.readFileSync(path.join(root, file), 'utf8');
const manifest = JSON.parse(read('plugin.json')),
  component = JSON.parse(read('panels/component.json'));
const bridge = fs.readFileSync(process.argv[2], 'utf8'),
  html = read('panels/watch.html');
assert.deepEqual(component.actions['watch-git'], { capability: 'desktop.git.status', localOnly: true });
assert.equal(component.actions['watch-notify'].capability, 'desktop.notify');
const standalone = manifest.contributions.find((i) => i.id === 'watch');
assert.equal(standalone.scope, 'project');
assert.deepEqual(standalone.when, {section:'flow-navigation',field:'sidebar-links',equals:true});
assert.equal(manifest.contributions.find((i) => i.id === 'desk').when, undefined);
assert.equal(manifest.contributions.find((i) => i.id === 'watch-open').action.target, 'watch');
assert.ok(Buffer.byteLength(html) < 65536);
const key = 'a'.repeat(32),
  topic = 'b'.repeat(32),
  project = JSON.stringify(['bots.v1', 'local', 'one']),
  rules = project.replace('bots.v1', 'scan.v1');
const queue = 'flow.goals.v1:' + key + '_' + topic + ':read',
  main = 'flow.goals.v1:' + key + ':read';
const bot = {
  name: '发布检查员',
  key,
  tools: 'read',
  purpose: '核对变更',
  chats: [{ id: topic, title: '支付接口' }],
};
const goal = '核对支付接口的改动并补充边界测试。';
let values = { [project]: [bot] };
(async () => {
  const browser = await require('playwright').chromium.launch();
  const errors = [];
  let page,
    $,
    click,
    wait,
    now = new Date('2027-01-04T01:00:00Z');
  async function mount(markup = html) {
    if (page) {
      values = await page.evaluate(() => values);
      await page.close();
    }
    page = await browser.newPage({
      viewport: { width: 390, height: 780 },
      deviceScaleFactor: 2,
      timezoneId: 'Asia/Shanghai',
    });
    page.setDefaultTimeout(5000);
    page.on('pageerror', (e) => errors.push(e.message));
    await page.clock.install({ time: now });
    await page.setContent(
      '<style>body{margin:0}iframe{width:100%;height:100vh;border:none}</style><body></body>',
    );
    await page.addScriptTag({ content: bridge });
    await page.evaluate(
      ({ markup, values }) => {
        Object.assign(window, {
          values,
          workspace: {
            connected: true,
            local: true,
            nodeId: 'local',
            project: { id: 'one', name: '发布工作台' },
          },
          calls: [],
          alerts: [],
          branch: 'main',
          files: [{ path: 'private-file-name', status: 'M', staged: false, unstaged: true }],
        });
        window.switchProject = (id, local = true) => {
          workspace = { ...workspace, local, project: { id, name: '项目 ' + id } };
          workInspectorPanelEvent(
            JSON.stringify({ type: 'hostState', field: 'workspace', value: workspace }),
          );
        };
        window.webkit = {
          messageHandlers: {
            workInspectorPanel: {
              postMessage(raw) {
                if (raw === 'ready') return;
                const { action, id, arguments: args } = JSON.parse(raw);
                calls.push(action);
                let value, error;
                if (action === 'workspace') value = { value: workspace };
                else if (action === 'bots-get')
                  value = { found: args.key in values, value: values[args.key] };
                else if (action === 'bots-set') {
                  if (window.failQueue && args.key.startsWith('flow.goals.')) error = '模拟存储失败';
                  else {
                    values[args.key] = args.value;
                    value = { stored: true };
                  }
                } else if (action === 'watch-git') {
                  const offset = args.offset;
                  value = {
                    isRepository: !window.noGit,
                    branch,
                    files: files.slice(offset, offset + 1),
                    nextOffset: offset + 1 < files.length ? offset + 1 : null,
                  };
                  if (window.hold) {
                    window.finish = () => workInspectorPanelReply(JSON.stringify({ id, value }));
                    return;
                  }
                } else if (action === 'watch-notify') {
                  alerts.push(args.text);
                  value = { shown: !window.throttled };
                } else if (action === 'entries') value = {};
                else if (action === 'flow-state') value = args.history ? [] : null;
                else throw Error('Unexpected action ' + action);
                workInspectorPanelReply(JSON.stringify({ id, value, error }));
              },
            },
          },
        };
        workInspectorPanelMount(markup);
      },
      { markup, values },
    );
    const f = page.frameLocator('iframe');
    $ = (q) => f.locator(q);
    click = (q) => $(q).click();
    wait = (text) => $('#result').filter({ hasText: text }).waitFor();
    if (markup === html) await $('#board').waitFor();
  }
  const tick = (ms) => page.clock.fastForward(ms);
  const record = (k) => page.evaluate((k) => values[k], k);
  const card = (text) => $('#jobs article').filter({ hasText: text });
  const act = (text, action) => card(text).getByRole('button', { name: action, exact: true }).click();
  const shot = async (name) => {
    if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') });
  };
  try {
    await mount();
    await click('#add');
    await $('#topic').selectOption(topic);
    await $('#goal').fill(goal);
    await $('#minutes').fill('0');
    await click('#save');
    await wait(/1–10080/);
    await $('#minutes').fill('1');
    await require('./theme.cjs')(page, $, () => shot('watch-dark'));
    assert.equal(await $('#goal').inputValue(), goal);
    await click('#save');
    await card(goal).waitFor();
    assert.equal(await record(queue), undefined);
    await tick(61000);
    await wait(/新增 1 条/);
    assert.equal((await record(queue)).items[0].text, goal);
    assert.equal((await record(queue)).items[0].watch, 'change');
    assert.ok(Number.isSafeInteger((await record(queue)).items[0].detected));
    assert.equal((await record(queue)).project, project);
    assert.equal(await record(main), undefined);
    assert.equal(await page.evaluate(() => alerts.length), 1);
    await tick(61000);
    await card(goal)
      .getByText(/变更列表未变/)
      .waitFor();
    await page.evaluate((queue) => {
      values[queue].items[0].batch = 'run1';
      files.push({ path: 'another-file', status: 'A', staged: true, unstaged: false });
    }, queue);
    await tick(61000);
    await wait(/新增 1 条/);
    assert.equal((await record(queue)).items.length, 2);
    assert.equal(await page.evaluate(() => calls.filter((a) => a === 'watch-git').length), 4);
    assert.doesNotMatch(
      await page.evaluate(() => JSON.stringify([alerts, values])),
      /private-file-name|another-file/,
    );
    await act(goal, '暂停');
    await wait(/已暂停/);
    await tick(180000);
    assert.equal(await page.evaluate(() => alerts.length), 2);
    await act(goal, '恢复');
    await wait(/已恢复/);
    const branch = '检查新分支上的发布配置。';
    await click('#add');
    await $('#event').selectOption('branch');
    await $('#minutes').fill('1');
    await $('#goal').fill(branch);
    await click('#save');
    await card(branch).waitFor();
    await act(branch, '立即检查');
    await card(branch)
      .getByText(/分支未变/)
      .waitFor();
    assert.equal(await record(main), undefined);
    await page.evaluate(() => (window.branch = 'feature/secret-name'));
    await tick(61000);
    await card(branch)
      .getByText(/已加入目标队列/)
      .waitFor();
    assert.equal((await record(main)).items.length, 1);
    assert.doesNotMatch(JSON.stringify(await record(rules)), /secret-name/);
    await shot('bot-watch');
    await page.setViewportSize({ width: 310, height: 740 });
    assert.ok(await $('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
    await act(branch, '删除');
    await act(branch, '确认删除计划');
    await wait(/已删除/);
    assert.equal((await record(main)).items.length, 1);
    await act(goal, '编辑');
    await $('#event').selectOption('dirty');
    await click('#save');
    await card(goal).waitFor();
    await act(goal, '立即检查');
    await card(goal)
      .getByText(/已有相同待办/)
      .waitFor();
    await page.evaluate(() => (window.noGit = true));
    await act(goal, '立即检查');
    await card(goal)
      .getByText(/没有可用的 Git/)
      .waitFor();
    await act(goal, '暂停');
    await wait(/已暂停/);
    const once = '核对本周交付清单。';
    await click('#add');
    await $('#event').selectOption('timer');
    await $('#when').selectOption('at');
    await $('#at').fill('2027-01-04T10:30');
    await $('#goal').fill(once);
    await click('#save');
    await card(once).waitFor();
    now = new Date('2027-01-05T01:00:00Z');
    await mount();
    await card(once).getByText('已结束').waitFor();
    assert.equal(await page.evaluate(() => alerts.length), 1);
    assert.equal(await page.evaluate(() => calls.includes('watch-git')), false);
    await mount();
    await tick(180000);
    assert.equal(await page.evaluate(() => alerts.length), 0);
    assert.equal((await record(main)).items.length, 2);
    await act(goal, '恢复');
    await wait(/已恢复/);
    now = new Date('2027-01-10T01:00:00Z');
    await mount();
    await wait(/已检查 1 项/);
    assert.equal(await page.evaluate(() => calls.filter((a) => a === 'watch-git').length), 1);
    await page.evaluate((project) => (values[project][0].tools = 'edit'), project);
    await tick(61000);
    await card(goal)
      .getByText(/接收目标已改变/)
      .waitFor();
    assert.equal((await record(rules))[0].enabled, false);
    await page.evaluate((project) => (values[project][0].tools = 'read'), project);
    await mount();
    const good = await record(queue);
    await page.evaluate((queue) => (values[queue].project = 'wrong'), queue);
    await act(goal, '立即检查');
    await card(goal)
      .getByText(/队列数据异常/)
      .waitFor();
    assert.equal((await record(queue)).project, 'wrong');
    await page.evaluate(
      ({ queue, good }) => {
        values[queue] = good;
        values[queue].items = Array.from({ length: 12 }, (_, i) => ({
          id: String(i).padStart(32, '0'),
          text: '排队任务 ' + i,
        }));
      },
      { queue, good },
    );
    await act(goal, '立即检查');
    await card(goal)
      .getByText(/队列已满/)
      .waitFor();
    const alertsBefore = await page.evaluate(() => alerts.length);
    await act(goal, '立即检查');
    await $('#add:enabled').waitFor();
    await page.waitForFunction(() => calls.filter((a) => a === 'watch-git').length === 3);
    assert.equal(await page.evaluate(() => alerts.length), alertsBefore);
    await page.evaluate(
      ({ queue, good }) => {
        values[queue] = good;
        window.calls=[];
        window.hold = true;
      },
      { queue, good },
    );
    await act(goal, '立即检查');
    await page.waitForFunction(() => !!window.finish);
    await page.evaluate(() => {
      switchProject('two');
      window.finish();
    });
    await $('#empty').filter({ hasText: /创建/ }).waitFor();
    assert.equal(await page.evaluate(() => calls.includes('bots-set')), false);
    await page.evaluate(() => switchProject('remote', false));
    await wait(/本机项目/);
    await tick(120000);
    await mount(read('panels/bots.html'));
    await $('#topic').selectOption(topic);
    await $('#queueLabel')
      .filter({ hasText: /1 待办/ })
      .waitFor();
    await click('#queueLabel');
    await $('#goalRows').getByText('载入分工').click();
    assert.equal(await $('#task').inputValue(), goal);
    assert.equal(await page.evaluate(() => calls.includes('flow-start')), false);
    // Keep the exact same stored queue across the watch, Bots and workflow panels.
    await mount(read('panels/workflow.html'));
    await click('[data-tab=events]');
    await $('#scope').selectOption(key + '_' + topic + ':read');
    await click('#startEvents');
    await $('#suggestions article').filter({ hasText: goal }).filter({ hasText: /巡检 · Git 变更/ }).waitFor();
    await click('#suggestions article button');
    await $('#activeTemplate').filter({ hasText: /并行审查/ }).waitFor();
    assert.equal(await $('#goal').inputValue(), good.items.find((i) => !i.batch).id);
    assert.equal(await page.evaluate(() => calls.some((c) => ['flow-start','bots-set','plan','bot-open'].includes(c))), false);
    assert.deepEqual(errors, []);
    console.log(
      'Timed and Git events, catch-up, pause, paging, isolation, notifications, deduplication and queue handoff passed',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
