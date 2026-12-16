// Exercise the real two-panel handoff without authorizing a model or Worker.
const assert = require('node:assert/strict');
module.exports = async ({ page, browser, bridge, flowHtml, shotDir, $, row, first, click, goals }) => {
  const card = row(first),
    state = (text) => card.getByText(text, { exact: true }).waitFor();
  const update = async (data) => {
    await page.evaluate((changes) => Object.assign(live, changes), data);
    await click('#refreshHome');
  };
  const c = { remaining: 0, round: 0, revision: 0, busy: false };
  const model = await page.evaluate(() => starts[0].coordinatorModel);
  assert.deepEqual(model, { provider: 'demo', id: 'review' });
  const worker = {
    role: '审查',
    task: '找出风险',
    state: 'running',
    attempt: 1,
    session: 'w',
    pending: false,
    activity: [],
    deps: [],
    text: '',
    tools: 'read',
  };
  await update({ base: 'abc', coordinator: c, coordinatorModel: model, workers: [worker] });
  await state('未开启复核');
  await card.getByText('前往协调者').click();
  await page.waitForFunction(() => window.hint?.index === 8);
  const { hint, batch } = await page.evaluate(() => ({ hint, batch: live }));
  assert.deepEqual(hint, { revision: 0, id: 'batch1', time: hint.time, index: 8 });
  assert.equal(await page.evaluate(() => calls.filter((c) => c.action === 'flow-control').length), 0);
  const flow = await browser.newPage({ viewport: { width: 390, height: 780 } });
  flow.setDefaultTimeout(4500);
  const errors = [];
  flow.on('pageerror', (e) => errors.push(e.message));
  try {
    await flow.setContent(
      '<style>body{margin:0}iframe{width:100%;height:100vh;border:none}</style><body></body>',
    );
    await flow.addScriptTag({ content: bridge });
    await flow.evaluate(
      ({ hint, batch, flowHtml }) => {
        window.operations = [];
        window.live = batch;
        window.webkit = {
          messageHandlers: {
            workInspectorPanel: {
              postMessage(raw) {
                if (raw === 'ready') return;
                const { action, arguments: args, id } = JSON.parse(raw);
                let value, error;
                if (action === 'bots-get') value = { found: true, value: hint };
                else if (action === 'session') value = { value: { activity: 'inactive' } };
                else if (action === 'flow-state')
                  value = args.models ? { models: [] } : { subscribed: true, value: live };
                else if (action === 'flow-control') {
                  operations.push(args);
                  if (window.cancel) {
                    window.cancel = false;
                    error = '已取消，未提交操作。';
                  } else value = { submitted: true };
                } else throw Error(action);
                workInspectorPanelReply(JSON.stringify({ id, value, error }));
              },
            },
          },
        };
        workInspectorPanelMount(flowHtml);
      },
      { hint, batch, flowHtml },
    );
    const f = flow.frameLocator('iframe'),
      find = (q) => f.locator(q),
      ops = () => flow.evaluate(() => operations);
    const emit = async () => {
      await flow.evaluate((batch) => {
        window.live = batch;
        workInspectorPanelEvent(JSON.stringify({ type: 'hostState', field: 'agentFlow', value: live }));
      }, batch);
      await update(batch);
    };
    await find('#coach').waitFor();
    assert.deepEqual(await ops(), []);
    await flow.evaluate(() => (window.cancel = true));
    await find('#coordinate').click();
    await find('#notice')
      .filter({ hasText: /已取消/ })
      .waitFor();
    assert.equal(await find('#coordinate').textContent(), '开启自动复核');
    await find('#coordinate').click();
    await flow.waitForFunction(() => operations.length === 2);
    assert.deepEqual((await ops())[1], { id: batch.id, operation: 'coordinate', attempt: 0, index: 8 });
    const review = batch.coordinator;
    Object.assign(review, { busy: true, round: 1, remaining: 2, revision: 2 });
    batch.workers[0].state = 'failed';
    await emit();
    await state('正在复核');
    await state('#1 审查 · 执行失败');
    await find('#coordinate').click();
    await flow.waitForFunction(() => operations.length === 3);
    assert.deepEqual((await ops())[2], { id: batch.id, operation: 'pause', attempt: 2, index: 8 });
    Object.assign(review, { remaining: 0, revision: 3 });
    await emit();
    await state('第 1 轮 · 后续 0 轮');
    assert.equal(await find('#coordinate').isDisabled(), true);
    Object.assign(review, { busy: false, error: '复核超时，请核对协调会话。' });
    await emit();
    await state('复核中断');
    assert.equal(await find('#coordinate').textContent(), '重新授权复核');
    const advice = {
      summary: '满减逻辑已核对，仍缺少退款测试。',
      replies: [{ worker: 1, text: '请补充失败原因。' }],
      next: { role: '测试设计', task: '补充退款金额边界用例', deps: [1] },
    };
    Object.assign(review, { error: null, busy: false, remaining: 1, round: 2, revision: 5, advice });
    batch.workers[0].state = 'question';
    await emit();
    await state('剩余 1 轮复核');
    await state('建议答复 #1 · 请补充失败原因。');
    await state('原批次依赖 #1');
    await $('#queue').evaluate((el) => el.scrollIntoView({ block: 'start' }));
    if (shotDir) await page.screenshot({ path: shotDir + '/bot-coach.png' });
    const copy = card.getByText('复制为独立目标草稿');
    await $('#task').fill('本地草稿');
    await copy.click();
    assert.equal(await $('#task').inputValue(), '本地草稿');
    await $('#task').fill('');
    await find('#suggestions button').last().click();
    assert.equal(await find('#extraPolicy .tools').inputValue(), 'none');
    await find('#instruction').fill('编辑中的分工');
    await find('#suggestions button').first().click();
    assert.equal(await find('#instruction').inputValue(), '编辑中的分工');
    await page.evaluate(() => live.coordinator.revision++);
    await copy.click();
    await $('#notice')
      .filter({ hasText: /复核已变化/ })
      .waitFor();
    assert.equal(await $('#task').inputValue(), '');
    Object.assign(review, { round: 3, revision: 6, remaining: 0 });
    await emit();
    await state('剩余 0 轮 · 需重新授权');
    await find('#sendWorker').click();
    await find('#notice')
      .filter({ hasText: /复核状态已改变/ })
      .waitFor();
    assert.equal((await ops()).length, 3);
    await copy.click();
    await $('#notice')
      .filter({ hasText: /不继承依赖/ })
      .waitFor();
    assert.equal(await $('#task').inputValue(), advice.next.task);
    assert.equal((await goals()).length, 2);
    await click('#enqueue');
    const added = $('#goalRows article')
      .filter({ hasText: advice.next.task })
      .filter({ hasText: '载入分工' });
    await added.waitFor();
    assert.equal((await goals()).length, 3);
    await added.getByText('移出队列').click();
    await $('#goalRows').getByText('确认操作').click();
    await $('#queueLabel').filter({ hasText: /2\/12/ }).waitFor();
    assert.equal(await page.evaluate(() => starts.length), 1);
    await find('#dismiss').click();
    await find('#suggestions button').last().click();
    await find('#instruction').fill('仅根据上游报告汇总遗漏');
    await find('#sendWorker').click();
    await flow.waitForFunction(() => operations.length === 4);
    assert.deepEqual((await ops())[3], {
      id: batch.id,
      index: 1,
      attempt: 0,
      operation: 'add',
      text: '',
      task: { role: '测试设计', task: '仅根据上游报告汇总遗漏', tools: 'none', deps: [1] },
    });
    batch.storage_error = 'disk';
    await emit();
    await state('批次保存失败，请保留窗口并人工核对。');
    assert.equal(await copy.count(), 0);
    assert.equal(await find('#coordinate').isDisabled(), true);
    batch.storage_error = null;
    review.advice = null;
    batch.workers[0].state = 'done';
    await emit();
    await state('已交付 · 1/1');
    assert.equal(await copy.count(), 0);
    assert.equal((await ops()).length, 4);
    await update({ coordinator: null, workers: [{ state: 'running', role: '核对' }] });
    assert.deepEqual(errors, []);
  } finally {
    await flow.close();
  }
  console.log('Queue review, opt-in, pause, handoff, stale suggestion and budget checks passed');
};
