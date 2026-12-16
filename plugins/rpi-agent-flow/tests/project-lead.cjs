const assert = require('node:assert/strict');
module.exports = async ({
  getPage,
  $,
  open,
  data,
  batches,
  source,
  second,
  third,
  project,
  key,
  count,
  idle,
  click,
  notice,
  record,
  shot,
}) => {
  const mail = project.replace('bots.v1', 'mail.v1'),
    task = (n) => $('#evidence article').nth(n - 1),
    button = (el, text) => el.getByRole('button', { name: text, exact: true }),
    draft = () => $('#leadDraft'),
    editor = () => $('#leadDraft textarea'),
    recipient = () => $('#leadDraft select').first(),
    kind = () => $('#leadDraft select').last(),
    prepare = async (n) => {
      await button(task(n), '起草协作').click();
      await editor().waitFor();
    },
    send = () => button(draft(), '发送到项目收件箱').click(),
    cancel = () => button(draft(), '取消草稿').click(),
    noOverflow = async () => assert.ok(await $('body').evaluate((el) => el.scrollWidth <= innerWidth));
  await open(data);
  let p = getPage();
  await p.setViewportSize({ width: 390, height: 955 });
  await $('.leadQueue summary').click();
  const rows = $('.leadQueue .leadRow');
  assert.equal(await rows.count(), 3);
  assert.match(await rows.first().innerText(), /#2 .*独立核对/);
  assert.match(await rows.first().innerText(), /影响 1 项/);
  await $('body').evaluate(() => scrollTo(0, 0));
  await shot('lead-queue');
  await $('.leadQueue select').selectOption(second.split(':')[0]);
  assert.equal(await rows.count(), 1);
  await rows.first().locator('button').click();
  assert.ok(await task(2).evaluate((el) => el === document.activeElement));
  await button(task(2), '返回负责人跟进').click();
  assert.ok(
    await rows
      .first()
      .locator('button')
      .evaluate((el) => el === document.activeElement),
  );
  await click('readReport');
  assert.ok(await $('.leadQueue select').isVisible());
  assert.equal(await rows.count(), 1);
  await button(task(3), '查看前置 #2').click();
  assert.equal(await count('flow-open'), 0);
  await button(task(2), '前往审批').click();
  await idle();
  await notice(/已打开 Worker/);
  assert.deepEqual(await p.evaluate(() => calls.find((x) => x.action === 'flow-open').args), {
    source: second,
    id: 'qa02',
    index: 1,
  });
  await p.evaluate((s) => (bySource[s].workers[1].session = 'replaced'), second);
  await button(task(2), '前往审批').click();
  await idle();
  await notice(/已变化/);
  assert.equal(await count('flow-open'), 1);
  await p.evaluate((s) => (bySource[s].workers[1].state = 'question'), second);
  await click('readReport');
  await button(task(2), '前往答复').click();
  await idle();
  assert.equal(await count('flow-open'), 2);
  await button(task(3), '打开来源对话').click();
  await idle();
  assert.equal(await count('bot-open'), 1);
  await p.setViewportSize({ width: 310, height: 780 });
  await prepare(3);
  await noOverflow();
  assert.equal(await recipient().inputValue(), second);
  assert.equal(await kind().inputValue(), 'help');
  assert.equal(await kind().locator('option[value=handoff]').count(), 0);
  assert.equal(await count('bots-set'), 0);
  assert.ok(await $('#readReport').isDisabled());
  assert.ok(await $('#backMail').isDisabled());
  assert.ok(await $('#reload').isDisabled());
  const text = '请核对跨月退款用例，在发布前回复验收结果。';
  await editor().fill(text);
  await require('./theme.cjs')(p, $, () => shot('lead-draft'));
  assert.equal(await editor().inputValue(), text);
  await p.evaluate((s) => bySource[s].workers[1].attempt++, second);
  await send();
  await idle();
  await notice(/关联任务已变化/);
  assert.equal(await editor().inputValue(), text);
  assert.equal(await count('bots-set'), 0);
  await cancel();
  await click('readReport');
  await prepare(3);
  await p.evaluate((k) => (values[k].objective = '另一个计划'), key);
  await send();
  await idle();
  await notice(/已变化/);
  assert.equal(await count('bots-set'), 0);
  await open(data);
  p = getPage();
  await prepare(3);
  await editor().fill(text);
  await send();
  await $('#mail').waitFor();
  assert.equal(await count('bots-set'), 1);
  assert.equal(await count('watch-notify'), 1);
  const saved = (await record(mail)).items[0];
  assert.equal(saved.text, text);
  assert.equal(saved.kind, 'help');
  assert.equal(saved.from.key, third.split(':')[0]);
  assert.equal(saved.to[0].key, second.split(':')[0]);
  assert.deepEqual(await record('flow.goals.v1:' + second), data['flow.goals.v1:' + second]);
  assert.doesNotMatch(JSON.stringify(saved), /private-session|原始报告|个人记忆/);
  await click('showReport');
  await prepare(3);
  await editor().fill(text);
  await send();
  await idle();
  await notice(/相同的未完成协作/);
  await cancel();
  assert.equal(await count('bots-set'), 1);
  await task(3).locator('summary').click();
  await button(task(3), '处理交接').click();
  await $('#mail').waitFor();
  const target = $(`[data-recipient="${saved.to[0].id}"]`);
  assert.ok(await target.evaluate((el) => document.activeElement === el));
  await button(target, '答复').click();
  await target.locator('textarea').fill('跨月用例已通过，待确认验收范围。');
  await button(target, '提交答复').click();
  await $('#mail[aria-busy=false]').waitFor();
  await click('showReport');
  await task(3).locator('summary').click();
  assert.match(await task(3).innerText(), /跨月用例已通过/);
  await p.setViewportSize({ width: 910, height: 800 });
  await $('#evidence').evaluate((el) => el.scrollIntoView());
  await noOverflow();
  await shot('lead-thread');
  await button(task(3), '核对答复').click();
  await $('#mail').waitFor();
  assert.ok(await button(target, '标为完成').isVisible());
  for (const name of ['plan', 'flow-start', 'draft', 'flow-control']) assert.equal(await count(name), 0);
  // #3 depends on #1 twice via different paths. Count it once.
  const blocked = structuredClone(batches);
  blocked[source].workers[1].state = 'running';
  blocked[second].workers[1].pending = true;
  await open(data, blocked);
  await $('.leadQueue summary').click();
  assert.match(await $('.leadQueue [data-number="1"]').innerText(), /影响 2 项/);
  assert.equal(await button(task(2), '前往审批').count(), 0);
  await prepare(2);
  assert.equal(await recipient().inputValue(), source);
  await cancel();
  await getPage().evaluate((s) => (bySource[s].goal = '替换后的目标'), second);
  await click('readReport');
  assert.equal(await button(task(2), '起草协作').count(), 0);
  const ready = structuredClone(data);
  delete ready['flow.goals.v1:' + second].items[0].batch;
  await open(ready);
  await prepare(1);
  assert.equal(await recipient().inputValue(), second);
  assert.equal(await kind().inputValue(), 'handoff');
  await send();
  await $('#mail').waitFor();
  const delivered = (await record(mail)).items[0];
  assert.equal(delivered.batch, 'dev01');
  assert.equal(delivered.kind, 'handoff');
  assert.equal(delivered.from.topic, source.split('_')[1].split(':')[0]);
  await open(data);
  p = getPage();
  await prepare(3);
  await p.evaluate((k) => (values[k].items[0].to[0].answer = '其他窗口答复'), mail);
  await send();
  await idle();
  await notice(/协作记录已变化/);
  assert.equal(await count('bots-set'), 0);
  await cancel();
  await click('readReport');
  await task(1).locator('summary').click();
  await button(task(1), '核对答复').click();
  await $('#mail').waitFor();
  assert.match(await $('#mailList').innerText(), /其他窗口答复/);
  await open(data);
  p = getPage();
  await prepare(3);
  await editor().fill('不能进入其他项目');
  await p.evaluate(() => (window.hold = 'flow-state'));
  await send();
  await p.waitForFunction(() => !!window.release);
  await p.evaluate(() => {
    change('another');
    release();
  });
  await $('#mail').waitFor();
  assert.equal(await count('bots-set'), 0);
  assert.equal(await editor().count(), 0);
  console.log(
    'Lead queue, upstream impact, native worker checks, scoped help, handoff, drafts and reply routing passed',
  );
};
