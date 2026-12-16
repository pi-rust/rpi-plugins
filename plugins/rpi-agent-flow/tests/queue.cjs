// Remount a fresh sandbox from only the host's persisted JSON on restart.
const assert = require('node:assert/strict');
module.exports = async ({ browser, bridge, html, flowHtml, shotDir }) => {
  const key = 'a'.repeat(32),
    topic = 'b'.repeat(32),
    scope = 'flow.goals.v1:' + key + ':read';
  const project = JSON.stringify(['bots.v1', 'local', 'one']);
  let values = {
    [project]: [
      {
        name: '发布检查员',
        purpose: '核对实现与测试',
        key,
        tools: 'read',
        model: { provider: 'demo', id: 'review' },
        chats: [{ id: topic, title: '支付接口' }],
      },
      { name: '独立成员', purpose: '核查', key: 'c'.repeat(32) },
    ],
  };
  let page, $, click, until;
  const status = (pattern) => $('#notice').filter({ hasText: pattern }).waitFor();
  const goals = () => page.evaluate((key) => values[key]?.items, scope);
  async function mount() {
    if (page) {
      values = await page.evaluate(() => values);
      await page.close();
    }
    page = await browser.newPage({ viewport: { width: 390, height: 780 }, deviceScaleFactor: 2 });
    page.setDefaultTimeout(4500);
    await page.setContent(
      '<style>body{margin:0}iframe{width:100%;height:100vh;border:none}</style><body></body>',
    );
    await page.addScriptTag({ content: bridge });
    await page.evaluate(
      ({ html, values, scope }) => {
        Object.assign(window, {
          values,
          calls: [],
          starts: [],
          live: null,
          runs: [],
          workspace: {
            connected: true,
            local: true,
            nodeId: 'local',
            project: { id: 'one', name: '发布工作台' },
          },
        });
        window.webkit = {
          messageHandlers: {
            workInspectorPanel: {
              postMessage(raw) {
                if (raw === 'ready') return;
                const { action, id, arguments: args } = JSON.parse(raw);
                calls.push({ action, args });
                let value, error;
                if (action === 'workspace') value = { value: workspace };
                else if (action === 'entries') value = {};
                else if (action === 'bots-get')
                  value = { found: args.key in values, value: values[args.key] };
                else if (action === 'bots-set') {
                  if (args.key === 'flow.focus.v1') {
                    window.hint = args.value;
                    value = { stored: true };
                  } else if (window.failLink && args.value.items?.some((i) => i.batch === 'batch3')) {
                    window.failLink = false;
                    error = '写入失败';
                  } else {
                    values[args.key] = args.value;
                    value = { stored: true };
                  }
                } else if (action === 'flow-state') {
                  if (window.unlinked) error = '请先打开专属对话。';
                  else value = args.history ? runs : live;
                } else if (action === 'bot-open') {
                  window.unlinked = false;
                  value = { opened: true };
                } else if (action === 'plan')
                  value = { text: JSON.stringify({ tasks: [{ role: '核对', task: '列出证据', deps: [] }] }) };
                else if (action === 'flow-start') {
                  if (!values[scope].items.some((i) => i.ticket)) error = 'missing reservation';
                  else if (window.cancel) {
                    window.cancel = false;
                    error = '已取消，未提交操作。';
                  } else {
                    starts.push(args);
                    live = {
                      id: 'batch' + starts.length,
                      goal: args.goal,
                      workers: [{ role: '核对', state: 'running', pending: false }],
                    };
                    value = { id: live.id };
                    if (window.lose) {
                      window.lose = false;
                      error = '模拟回执丢失';
                    }
                    if (window.hang) return;
                  }
                } else error = 'Unexpected ' + action;
                workInspectorPanelReply(JSON.stringify({ id, value, error }));
              },
            },
          },
        };
        workInspectorPanelMount(html);
      },
      { html, values, scope },
    );
    const frame = page.frameLocator('iframe');
    $ = (q) => frame.locator(q);
    click = (q) => $(q).click();
    until = (pattern) => $('#queueLabel').filter({ hasText: pattern }).waitFor();
    await until(/待办/);
  }
  const row = (text) => $('#goalRows article').filter({ hasText: text });
  const action = (text, label) => row(text).getByRole('button', { name: label, exact: true }).click();
  const enqueue = async (text) => {
    await $('#task').fill(text);
    await click('#enqueue');
    await row(text).waitFor();
    assert.equal(await $('#task').inputValue(), '');
  };
  const first = '核对满减边界',
    second = '复查支付失败后的退款流程';
  try {
    await mount();
    await $('#task').fill('测'.repeat(301));
    await click('#enqueue');
    await status(/900/);
    await enqueue(first);
    await enqueue(second);
    await $('#task').fill(first);
    await click('#enqueue');
    await status(/相同目标/);
    assert.equal((await goals()).length, 2);
    await action(second, '置顶');
    await status(/队列已更新/);
    assert.equal((await goals())[0].text, second);
    await $('#task').fill('保留未提交的草稿');
    await action(first, '载入分工');
    await status(/未覆盖/);
    assert.equal(await $('#task').inputValue(), '保留未提交的草稿');
    await $('#topic').selectOption(topic);
    await until(/0 待办/);
    await enqueue('专题独立目标');
    await $('.person').last().click();
    await until(/0 待办/);
    assert.equal(await $('#goalRows article').count(), 0);
    assert.equal(
      await page.evaluate(() => calls.some((c) => ['plan', 'flow-start', 'bot-open'].includes(c.action))),
      false,
    );
    await mount();
    await until(/2 待办/);
    await click('#queueLabel');
    assert.equal(await $('#goalRows article').count(), 2);
    await action(first, '载入分工');
    assert.equal(await $('#task').inputValue(), first);
    await click('#open');
    await status(/队列目标/);
    await click('#makePlan');
    await $('#planBox').waitFor();
    await click('#unloadGoal');
    assert.equal(await $('#planBox').isVisible(), false);
    await action(first, '载入分工');
    await page.evaluate(() => (window.cancel = true));
    await click('#delegate');
    await status(/已取消/);
    assert.equal(await page.evaluate(() => starts.length), 0);
    assert.ok((await goals()).every((i) => !i.ticket));
    await action(first, '载入分工');
    await click('#makePlan');
    await $('#planBox').waitFor();
    await click('#dispatchPlan');
    await row(first).getByText('执行中 · 0/1').waitFor();
    assert.equal((await goals())[1].batch, 'batch1');
    assert.equal(await page.evaluate(() => starts[0].tasks[0].role), '核对');
    await require('./review.cjs')({ page, browser, bridge, flowHtml, shotDir, $, row, first, click, goals });
    await page.evaluate(() => (live.workers[0].state = 'approval'));
    await click('#refreshHome');
    await row(first).getByText('待处理 1 · 0/1').waitFor();
    await page.evaluate(() => (live.workers[0].state = 'done'));
    await click('#refreshHome');
    await row(first).getByText('已完成 · 1/1').waitFor();
    await $('#conversations').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    if (shotDir) await page.screenshot({ path: shotDir + '/bot-goals.png' });
    await action(second, '载入分工');
    await page.evaluate(() => (window.lose = true));
    await click('#delegate');
    await status(/回执丢失/);
    assert.ok((await goals())[0].ticket);
    const recovery = {
      route: { id: 'agent-flow/start-dev', version: 1, title: '软件研发' },
      starter: { team: 'c'.repeat(32), roster: '1'.repeat(16) },
      refs: ['d'.repeat(32)], rank: 2, due: 1799150400000,
    };
    const workflow = { ...recovery.route, time: 1799150000000 };
    const decorate = () => page.evaluate(({ scope, extra }) => {
      Object.assign(values[scope].items.find((x) => x.ticket), extra);
    }, { scope, extra: { ...recovery, workflow } });
    await decorate();
    await click('#reloadQueue');
    await until(/1 待核对/);
    assert.equal(await row(second).getByText('载入分工').count(), 0);
    await action(second, '关联当前批次');
    await action(second, '确认操作');
    await status(/队列已更新/);
    assert.deepEqual((await goals())[0], {
      id: (await goals())[0].id, text: second, batch: 'batch2', ...recovery, workflow,
    });
    assert.equal(await page.evaluate(() => starts.length), 2);
    await enqueue('保存回执失败');
    await action('保存回执失败', '载入分工');
    await page.evaluate(() => (window.failLink = true));
    await click('#delegate');
    await status(/已派发 batch3/);
    await decorate();
    await mount();
    await until(/1 待核对/);
    assert.equal(await page.evaluate(() => starts.length), 0);
    await page.evaluate(() => {
      window.unlinked = true;
      window.runs = [{ id: 'batch1', goal: '旧批次', done: 1, total: 1 }];
    });
    await click('#linkQueue');
    await row(first).getByText('历史批次 · 1/1').waitFor();
    assert.equal(await page.evaluate(() => calls.find((c) => c.action === 'bot-open').args.draft), undefined);
    await action('保存回执失败', '恢复待办');
    await action('保存回执失败', '确认操作');
    await status(/队列已更新/);
    assert.equal(await page.evaluate(() => starts.length), 0);
    const restored = (await goals()).find((i) => i.text === '保存回执失败');
    assert.deepEqual(restored, { id: restored.id, text: restored.text, ...recovery });
    assert.equal(await row(restored.text).getByText('载入分工').count(), 0);
    // Continue exercising the ordinary manual queue with an unbound fixture.
    await page.evaluate(({ scope, id }) => {
      values[scope].items = values[scope].items.map((x) => x.id === id ? { id, text: x.text } : x);
    }, { scope, id: restored.id });
    await click('#reloadQueue');
    await row(restored.text).getByText('载入分工').waitFor();
    await action(first, '移出队列');
    await action(first, '取消');
    assert.equal((await goals()).length, 3);
    await action(first, '移出队列');
    await action(first, '确认操作');
    await until(/2\/12/);
    await action('保存回执失败', '载入分工');
    await page.evaluate(() => (window.hang = true));
    await click('#delegate');
    await page.waitForFunction(() => starts.length === 1);
    await mount();
    await until(/待核对/);
    assert.equal(await page.evaluate(() => starts.length), 0);
    await page.evaluate((scope) => {
      values[scope].items[0].text = '其他窗口修改';
    }, scope);
    await $('#task').fill('新目标');
    await click('#enqueue');
    await until(/需重读/);
    assert.equal(await $('#task').inputValue(), '新目标');
    assert.equal((await goals())[0].text, '其他窗口修改');
    await page.evaluate((scope) => (values[scope].project = 'wrong'), scope);
    await click('#reloadQueue');
    await $('#queueInfo')
      .filter({ hasText: /队列数据异常/ })
      .waitFor();
    assert.equal(await $('#goalRows article').count(), 0);
    console.log(
      'Queue remount, draft isolation, approval cancellation, tracking, missing receipts and stale writes passed',
    );
  } finally {
    await page?.close();
  }
};
