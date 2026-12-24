// Exercise the packaged project panel using the desktop's sandbox bridge.
const assert = require('node:assert/strict'),
  fs = require('node:fs'),
  path = require('node:path');
const root = process.argv[3],
  read = (name) => fs.readFileSync(path.join(root, name), 'utf8');
const html = read('panels/inbox.html'),
  bridge = fs.readFileSync(process.argv[2], 'utf8');
const manifest = JSON.parse(read('plugin.json')),
  spec = JSON.parse(read('panels/component.json'));
assert.ok(Buffer.byteLength(html) <= 65536);
assert.equal(spec.panels.find((p) => p.id === 'inbox').entry, 'inbox.html');
assert.equal(manifest.contributions.find((i) => i.id === 'inbox').scope, 'project');
assert.equal(manifest.contributions.find((i) => i.id === 'inbox-open').action.target, 'inbox');
const a = 'a'.repeat(32),
  b = 'b'.repeat(32),
  d = 'd'.repeat(32),
  t = 'c'.repeat(32),
  g = '1'.repeat(32);
const project = JSON.stringify(['bots.v1', 'local', 'one']),
  mail = project.replace('bots.v1', 'mail.v1');
const origin = `${a}_${t}:read`,
  from = 'flow.goals.v1:' + origin,
  dest = 'flow.goals.v1:' + b + ':none';
const profiles = [
  {
    key: a,
    name: '交付负责人',
    purpose: '核对交付',
    tools: 'read',
    model: { id: 'lead', provider: 'fixture' },
    chats: [{ id: t, title: '订单发布' }],
    memory: 'private memory',
  },
  { key: b, name: '测试设计', purpose: '边界用例', tools: 'none' },
  { key: d, name: '代码评审', purpose: '审查变更', tools: 'edit' },
];
const values = {
  [project]: profiles,
  [from]: {
    project,
    items: [
      { id: g, text: '核验订单优惠与退款规则', batch: 'run-1' },
      { id: '2'.repeat(32), text: '回执未知', ticket: t },
    ],
  },
};
const setup = ({ html, values, origin }) => {
  Object.assign(window, {
    values,
    workspace: { nodeId: 'local', local: true, connected: true, project: { id: 'one', name: '订单服务' } },
    calls: [],
    batch: 'run-1',
  });
  window.change = (id, local = true) => {
    workspace = { ...workspace, local, project: { id, name: id } };
    workInspectorPanelEvent(JSON.stringify({ type: 'hostState', field: 'workspace', value: workspace }));
  };
  window.webkit = {
    messageHandlers: {
      workInspectorPanel: {
        postMessage(raw) {
          if (raw === 'ready') return;
          const { id, action, arguments: args } = JSON.parse(raw);
          calls.push({ action, args });
          let value, error;
          if (action === 'workspace') value = { value: workspace };
          else if (action === 'bots-get') value = { found: args.key in values, value: values[args.key] };
          else if (action === 'bots-set') {
            const queue = args.key.startsWith('flow.goals.');
            if (queue && window.rejectQueue) {
              window.rejectQueue = false;
              error = '模拟写入失败';
            } else {
              values[args.key] = args.value;
              value = { stored: true };
              if (window.changeOnTicket && args.key === window.changeOnTicket.queue && args.value.items?.some((i) => i.ticket)) {
                values[window.changeOnTicket.mail].items[0].to[0].returning = Date.now();
                window.changeOnTicket = null;
              }
            }
            if (window.loseKey === args.key || (window.lost && queue)) {
              window.loseKey = null;
              window.lost = false;
              error = '模拟丢失回执';
            }
          } else if (action === 'entries') value = {};
          else if (action === 'flow-start') {
            const q = 'flow.goals.v1:' + args.source;
            if (!values[q]?.items.some((i) => i.ticket)) throw Error('missing queue reservation');
            window.progress = { id: 'transfer-run', goal: args.goal, workers: args.tasks.map((t, i) => ({
              ...t, state: 'done', attempt: 1, session: 'worker-' + i, deliveryReport: '公开验收报告 ' + i,
            })) };
            value = { id: progress.id };
          } else if (action === 'watch-notify') value = { shown: !window.muted };
          else if (action === 'bot-open') {
            if (window.cancel) error = '已取消打开会话。';
            else value = { opened: true };
          } else if (action === 'flow-state') {
            value = args.history && window.transferFixture ? [] : args.source === origin ? { id: batch, workers: [] } : window.progress || null;
            if (window.hold) {
              window.release = () => workInspectorPanelReply(JSON.stringify({ id, value }));
              return;
            }
          } else throw Error('Unexpected action ' + action);
          if (window.holdRead === args.key && action === 'bots-get') {
            window.release = () => workInspectorPanelReply(JSON.stringify({ id, value, error }));
            return;
          }
          workInspectorPanelReply(JSON.stringify({ id, value, error }));
        },
      },
    },
  };
  workInspectorPanelMount(html);
};
(async () => {
  const browser = await require('playwright').chromium.launch();
  let page;
  const errors = [];
  try {
    const mount = async (initial, markup = html) => {
      const v = initial || (page ? await page.evaluate(() => values) : values);
      if (page) await page.close();
      page = await browser.newPage({
        viewport: { width: 390, height: 850 },
        deviceScaleFactor: 2,
        timezoneId: 'Asia/Shanghai',
      });
      page.setDefaultTimeout(4500);
      page.on('pageerror', (e) => errors.push(e.message));
      await page.clock.install({ time: new Date('2027-01-04T01:00:00Z') });
      await page.setContent(
        '<style>body{margin:0}iframe{width:100%;height:100vh;border:none}</style><body></body>',
      );
      await page.addScriptTag({ content: bridge });
      await page.evaluate(setup, { html: markup, values: v, origin });
      if (markup === html) await $('#mail').waitFor();
    };
    const $ = (q) => page.frameLocator('iframe').locator(q),
      click = (q) => $(q).click(),
      idle = () => $('#mail[aria-busy=false]').waitFor();
    const press = async (name, index = 0) => {
      await $('#mailList').getByRole('button', { name, exact: true }).nth(index).click();
      await idle();
    };
    const notice = (pattern) => $('#result').filter({ hasText: pattern }).waitFor();
    const select = async (key) => {
      await $('#mailBot').selectOption(key);
      await click('[data-box=in]');
    };
    const data = () => page.evaluate((k) => values[k].items, mail);
    const count = (name) => page.evaluate((n) => calls.filter((c) => c.action === n).length, name);
    const shot = async (name) => {
      if (process.env.SHOTS) await page.screenshot({ path: path.join(process.env.SHOTS, name + '.png') });
    };
    const text = '请复核满减边界和部分退款，附测试依据。';
    const draft = async (kind, body) => {
      await click('#newMail');
      await idle();
      await $('#sender').selectOption(origin);
      await idle();
      await $('#origin').selectOption(g);
      await $('#kind').selectOption(kind);
      await $('#addresses input').first().check();
      await $('#addresses input').last().check();
      await $('#request').fill(body);
    };
    const send = async () => {
      await click('#submitMail');
      await idle();
    };
    const desk = await browser.newPage();
    await desk.clock.install({ time: new Date('2027-01-04T01:00:00Z') });
    await desk.setContent('<body></body>');
    await desk.addScriptTag({ content: bridge });
    await desk.evaluate(setup, { html: read('panels/desk.html'), values, origin });
    const dash = desk.frameLocator('iframe');
    await dash
      .locator('#deskMeta')
      .filter({ hasText: /已关联/ })
      .waitFor();
    await dash.locator('[data-view=goals]').click();
    await dash.getByText('在收件箱协作').click();
    await dash
      .locator('#deskNotice')
      .filter({ hasText: /载入工作台目标/ })
      .waitFor();
    values['flow.mail.pick.v1'] = await desk.evaluate(() => values['flow.mail.pick.v1']);
    await desk.close();
    await mount();
    await click('#pick');
    await idle();
    assert.equal(await $('#origin').inputValue(), g);
    assert.equal(await $('#request').inputValue(), '核验订单优惠与退款规则');
    await click('#reload');
    await notice(/丢弃/);
    assert.equal(await $('#request').inputValue(), '核验订单优惠与退款规则');
    await $('#origin').selectOption('');
    assert.equal(await $('#request').inputValue(), '');
    await click('#discard');
    await page.clock.fastForward(121000);
    await click('#pick');
    await idle();
    await notice(/已过期/);
    assert.equal(await $('#request').inputValue(), '');
    await click('#discard');
    assert.equal(await count('bot-open'), 0);
    assert.equal(await count('bots-set'), 0);
    await draft('handoff', text);
    assert.ok(
      await $('#origin option')
        .last()
        .evaluate((o) => o.disabled),
    );
    await send();
    await notice(/接收人数/);
    await $('#kind').selectOption('review');
    await require('./theme.cjs')(page, $, () => shot('inbox-dark'));
    assert.equal(await $('#request').inputValue(), text);
    await send();
    await notice(/本机提醒/);
    const [record] = await data();
    assert.equal(record.from.topic, t);
    assert.equal(record.batch, 'run-1');
    assert.equal(record.to.length, 2);
    assert.equal(record.goal, g);
    assert.doesNotMatch(JSON.stringify(record), /private memory|fixture|核验订单优惠/);
    await draft('review', text);
    await send();
    await notice(/相同的未完成/);
    assert.equal((await data()).length, 1);
    await click('#discard');
    await press('提醒');
    await press('提醒');
    await notice(/一分钟/);
    assert.equal(await count('watch-notify'), 2);
    await page.evaluate(() => (window.cancel = true));
    await press('前往团队通信');
    await notice(/取消/);
    assert.equal(await count('flow-state'), 0);
    await page.evaluate(() => {
      window.cancel = false;
      window.batch = 'other';
    });
    await press('前往团队通信');
    await notice(/不匹配/);
    assert.equal(await page.evaluate(() => values['flow.focus.v1']), undefined);
    await page.evaluate(() => (window.batch = 'run-1'));
    await press('前往团队通信');
    await notice(/两分钟/);
    const focus = await page.evaluate(() => values['flow.focus.v1']);
    assert.equal(focus.id, 'run-1');
    assert.equal(focus.index, 9);
    assert.deepEqual(Object.keys(focus).sort(), ['id', 'index', 'time']);
    assert.deepEqual(await page.evaluate(() => calls.find((c) => c.action === 'bot-open').args), {
      key: a + '_' + t,
      title: 'Bot · 交付负责人 · 订单发布',
      tools: 'read',
      model: profiles[0].model,
    });
    await select(b);
    await page.evaluate(() => (window.lost = true));
    await press('加入我的队列');
    await notice(/丢失回执/);
    assert.ok((await data())[0].to[0].intent);
    await mount();
    await select(b);
    await press('核对原入队记录');
    await notice(/未重复提交/);
    assert.equal(await page.evaluate((k) => values[k].items.length, dest), 1);
    assert.equal(await count('flow-start'), 0);
    await press('核对执行进度');
    await notice(/等待在 Bots/);
    await page.evaluate((k) => (values[k].items[0].batch = 'work-2'), dest);
    await press('核对执行进度');
    await notice(/进度未知/);
    await page.evaluate(
      () => (window.progress = { id: 'work-2', workers: [{ state: 'done' }, { state: 'running' }] }),
    );
    await press('核对执行进度');
    await notice(/已交付 1\/2/);
    await press('答复');
    await $('#mailList textarea').fill('已补充临界值和退款分摊的测试用例。');
    await press('提交答复');
    assert.ok((await data())[0].to[0].answer);
    assert.ok(!(await data())[0].to[1].answer);
    await select(d);
    await page.evaluate(() => (window.rejectQueue = true));
    await press('加入我的队列');
    await press('核对原入队记录');
    await notice(/未核对到/);
    await press('撤销入队申请');
    await press('确认撤销入队申请');
    await notice(/已撤销/);
    await select(a);
    await click('[data-box=out]');
    await shot('bot-mail');
    await press('标为完成');
    await press('确认标为完成');
    assert.ok((await data())[0].to[0].done);
    assert.ok(!(await data())[0].to[1].done);
    await $('#phase').selectOption('已完成');
    assert.equal(await $('.thread').count(), 1);
    await $('#query').fill('未匹配');
    assert.equal(await $('.thread').count(), 0);
    await click('[data-box=out]');
    await draft('help', '请检查另一项风险。');
    await $('#addresses input').last().uncheck();
    await page.evaluate(() => (window.muted = true));
    await send();
    await notice(/提醒未确认/);
    await page.evaluate((k) => delete values[k].items[0].batch, from);
    await draft('handoff', '跟进退款进度。');
    await $('#addresses input').last().uncheck();
    await send();
    assert.equal((await data()).length, 3);
    await page.evaluate((k) => (values[k].items[0].batch = 'run-1'), from);
    await $('#mailList summary').first().click();
    await press('关联新批次');
    await press('确认关联新批次');
    await notice(/已关联原目标批次/);
    assert.equal((await data())[0].batch, 'run-1');
    await press('标为完成');
    await press('确认标为完成');
    await click('[data-box=all]');
    await press('移除记录');
    await press('确认移除记录');
    assert.equal((await data()).length, 2);
    await click('[data-box=out]');
    await page.setViewportSize({ width: 310, height: 740 });
    assert.ok(await $('body').evaluate((b) => b.scrollWidth <= b.clientWidth));
    await page.evaluate((k) => (values[k][1].tools = 'read'), project);
    await press('提醒');
    await notice(/成员配置已更新/);
    await mount();
    await select(b);
    await $('#mailList')
      .getByText(/只保留记录/)
      .first()
      .waitFor();
    assert.equal(await $('#mailList textarea').count(), 0);
    await page.evaluate((k) => (values[k][1].tools = 'none'), project);
    await mount();
    await select(b);
    await page.evaluate((k) => (values[k].items[0].text = '外部修改'), mail);
    await press('加入我的队列');
    await notice(/协作记录已更新/);
    await mount();
    await click('[data-box=out]');
    await page.evaluate(() => (window.hold = true));
    await $('#mailList').getByText('前往团队通信').first().click();
    await page.waitForFunction(() => !!window.release);
    await page.evaluate(() => {
      change('other');
      release();
    });
    await $('#mailList')
      .getByText(/至少两位/)
      .waitFor();
    assert.equal(await count('bots-set'), 0);
    assert.equal(await $('#request').inputValue(), '');
    await page.evaluate(() => change('remote', false));
    await notice(/本机项目/);
    assert.ok(await $('#mail').isHidden());
    await require('./assignment.cjs')({
      getPage: () => page, $, click, idle, mount, notice, select, data, count, shot, read,
      project, mail, origin, from, dest, a, b, d, profiles,
    });
    assert.deepEqual(errors, []);
    console.log(
      'Inbox: multi-recipient requests, receipts, replies, reminders, Mess navigation, isolation and recovery passed',
    );
  } finally {
    await browser.close();
  }
})().catch((e) => {
  console.error(e);
  process.exitCode = 1;
});
