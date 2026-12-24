// Pass a real Bot-panel handoff through the sandbox bootstrap of a second
// panel. All native operations below are fixtures, including room membership.
const assert = require('node:assert/strict');
const path = require('node:path');
const fs = require('node:fs');
module.exports = async ({ page, $, click, shot, run, room, team, root, bridge }) => {
  const status = $('#teamRoomStatus');
  const getLink = () => page.evaluate((key) => values[key], 'flow.team.v1:' + run.source);
  assert.deepEqual(await getLink(), { batch: 'active', team: team.id, members: team.members });
  assert.ok(!JSON.stringify(run).includes(room));
  await $('#task').fill('核验满减规则，遇到歧义时向审查员确认。');
  await click('#teamManual');
  await $('#asker').selectOption('2');
  assert.equal(await $('#helper').inputValue(), '1');
  assert.equal(await $('.depends:checked').count(), 1);
  await $('.depends').uncheck();
  await click('#dispatchPlan');
  await $('#notice')
    .filter({ hasText: /勾选等待协助者/ })
    .waitFor();
  await $('.depends').check();
  assert.match(await $('#pairNote').textContent(), /手动问答/);
  await click('#toolFree');
  assert.deepEqual(await $('#planned select').evaluateAll((ns) => ns.map((n) => n.value)), ['none', 'none']);
  assert.match(await $('#pairNote').textContent(), /自动问答/);
  await page.setViewportSize({ width: 390, height: 780 });
  await $('#planBox').evaluate((el) => el.scrollIntoView({ block: 'start' }));
  await shot('bot-assist');
  await click('#dispatchPlan');
  await $('#notice')
    .filter({ hasText: /已派发/ })
    .waitFor();
  const plan = await page.evaluate(() => plans.at(-1));
  assert.deepEqual(plan.tasks[1].deps, [1]);
  assert.match(plan.tasks[1].task, /QUESTION: #1 /);
  assert.ok(plan.tasks.every((t) => t.tools === 'none'));
  assert.ok(!JSON.stringify(plan).includes(room));
  const batch = await page.evaluate((plan) => {
    const b = batches[plan.source];
    b.base = 'abcdef';
    b.workers = b.workers.map((w, i) => ({
      ...w,
      ...plan.tasks[i],
      activity: [],
      state: i ? 'question' : 'done',
      text: i ? '#1 边界是否包含等号？' : '交付报告',
    }));
    return b;
  }, plan);
  await click('#refreshHome');
  await status.getByText(/指定求助 #2 → #1/).waitFor();
  await status.getByText(/已保存房间/).waitFor();
  await status.getByText('前往团队通信').click();
  await page.waitForFunction((room) => window.focusHint?.room === room, room);
  const hint = await page.evaluate(() => window.focusHint);
  assert.deepEqual(hint, { id: batch.id, time: hint.time, index: 9, room });
  const flow = await page.context().browser().newPage();
  flow.setDefaultTimeout(4500);
  const errors = [];
  flow.on('pageerror', (e) => errors.push(e.message));
  try {
    await flow.setContent(
      '<body style="margin:0"><style>iframe{width:100%;height:100vh;border:0}</style></body>',
    );
    await flow.addScriptTag({ content: bridge });
    await flow.evaluate(
      ({ hint, batch, html }) => {
        window.ops = [];
        window.live = batch;
        window.webkit = {
          messageHandlers: {
            workInspectorPanel: {
              postMessage(raw) {
                if (raw === 'ready') return;
                const { action, arguments: args, id } = JSON.parse(raw);
                let value;
                if (action === 'bots-get') value = { found: true, value: hint };
                else if (action === 'session') value = { value: { activity: 'inactive' } };
                else if (action === 'flow-state')
                  value = args.roomPage ? { agents: [], messages: [] } : { subscribed: true, value: live };
                else if (action === 'flow-control') {
                  ops.push(args);
                  if (args.operation === 'roomBind')
                    live.room = {
                      key: 'current',
                      local: false,
                      room: args.room,
                      kind: args.kind,
                      display: '测试用户',
                      name: '测试群组',
                      peers: [{ index: 0, name: '代码检查员' }],
                    };
                  else if (args.operation === 'roomAutomate')
                    live.automation = {
                      from: 1,
                      to: 0,
                      token: 'test-only',
                      rounds: args.rounds,
                      calls: 0,
                      active: true,
                      status: '已授权',
                    };
                  else if (args.operation === 'roomRevoke')
                    live.automation = { ...live.automation, active: false, status: '已撤销' };
                  else throw Error('Unexpected operation: ' + args.operation);
                  value = {
                    binding: live.room,
                    automation: live.automation,
                    receipt: { agents: [], messages: [] },
                  };
                } else throw Error(action);
                workInspectorPanelReply(JSON.stringify({ id, value }));
              },
            },
          },
        };
        workInspectorPanelMount(html);
      },
      { hint, batch, html: fs.readFileSync(path.join(root, 'panels/flow.html'), 'utf8') },
    );
    const f = flow.frameLocator('iframe'),
      by = (id) => f.locator('#' + id);
    await by('roomId').waitFor();
    assert.equal(await by('roomId').inputValue(), room);
    assert.equal(await by('roomKind').inputValue(), 'human');
    assert.deepEqual(await flow.evaluate(() => ops), []);
    await by('bindRoom').click();
    await by('routes')
      .getByText(/指定求助/)
      .click();
    assert.deepEqual(await flow.evaluate(() => ops), [
      { id: batch.id, operation: 'roomBind', room, kind: 'human' },
    ]);
    assert.equal(await by('peerText').inputValue(), '边界是否包含等号？');
    await by('peerRounds').selectOption('2');
    await by('grantPeer').click();
    await by('revokePeer').waitFor();
    assert.deepEqual(await flow.evaluate(() => ops[1]), {
      id: batch.id,
      operation: 'roomAutomate',
      key: 'current',
      from: 1,
      to: 0,
      attempt: 1,
      peerAttempt: 1,
      rounds: 2,
    });
    const sync = async () => {
      const current = await flow.evaluate(() => live);
      await page.evaluate(({ src, current }) => (batches[src] = current), { src: plan.source, current });
      await click('#refreshHome');
    };
    await sync();
    await status.getByText(/自动问答中/).waitFor();
    await status.getByText(/前往撤销或查看/).waitFor();
    await status.evaluate((el) => el.scrollIntoView({ block: 'start' }));
    await shot('bot-group');
    await by('revokePeer').click();
    await by('revokePeer').waitFor({ state: 'hidden' });
    await sync();
    await status.getByText(/已撤销/).waitFor();
    assert.deepEqual(await flow.evaluate(() => ops[2]), {
      operation: 'roomRevoke',
      token: 'test-only',
      id: batch.id,
    });
    assert.doesNotMatch(await page.evaluate(() => JSON.stringify(values)), /test-only|边界是否包含等号/);
    assert.deepEqual(errors, []);
  } finally {
    await flow.close();
  }
  await click('#teamEdit');
  await $('#teamRoom').fill('');
  await click('#useRoom');
  await $('#notice')
    .filter({ hasText: /已填入当前用户房间/ })
    .waitFor();
  assert.equal(await $('#teamRoom').inputValue(), room);
  await page.evaluate((src) => (batches[src].room.key = 'changed'), plan.source);
  await $('#teamRoom').fill('');
  await click('#useRoom');
  await $('#notice')
    .filter({ hasText: /房间已改变/ })
    .waitFor();
  assert.equal(await $('#teamRoom').inputValue(), '');
  for (const change of [{ local: true }, { local: false, kind: 'agent' }]) {
    await page.evaluate(({ src, change }) => Object.assign(batches[src].room, change), {
      src: plan.source,
      change,
    });
    await click('#refreshHome');
    await $('#useRoom').waitFor({ state: 'hidden' });
    await status.getByText(change.local ? /本机临时房间/ : /Agent 身份/).waitFor();
  }
  await click('#teamCancel');
  await page.evaluate((src) => {
    batches[src].room.room = 'other';
  }, plan.source);
  await click('#refreshHome');
  await status.getByText(/当前房间与团队/).waitFor();
  await page.evaluate((src) => {
    batches[src].room = null;
    batches[src].id = 'other';
  }, plan.source);
  await click('#refreshHome');
  await status.getByText('团队通信 · Mess').waitFor();
  assert.ok(!(await status.textContent()).includes(room));
  await status.getByText('前往团队通信').click();
  await page.waitForFunction(() => window.focusHint.id === 'other');
  assert.equal(await page.evaluate(() => window.focusHint.room), undefined);
};
