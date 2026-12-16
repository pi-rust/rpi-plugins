// Only the report selected for extraction should be visible to the planner.
const assert = require('node:assert/strict');
module.exports = async ({ page, frame, $, click, shot, run }) => {
  const count = await page.evaluate(() => requests.length);
  const stored = () => page.evaluate(() => Object.values(values)[0][1].memory);
  const original = await stored();
  const state = (pattern) => $('#extractState').filter({ hasText: pattern }).waitFor();
  const mock = (facts, extra = {}) =>
    page.evaluate(
      ({ facts, extra }) => (window.invalidPlan = { text: JSON.stringify({ facts }), ...extra }),
      { facts, extra },
    );
  const extract = () => $('#activity').getByRole('button', { name: 'AI 提炼记忆' }).click();
  await extract();
  assert.equal(await $('#extractText').inputValue(), '交付自测通过');
  await $('#memo').fill(original + '\n本地未保存内容');
  await $('#extractText').fill('例'.repeat(1400));
  await click('#extractFacts');
  await state(/4096/);
  assert.equal(await page.evaluate(() => requests.length), count);
  await $('#extractText').fill('满 10000 分减 1000 分。金额字段使用整数。');
  await mock(['hello'], { truncated: true });
  await click('#extractFacts');
  await state(/不完整/);
  const req = await page.evaluate(() => requests.at(-1));
  assert.match(req.prompt, /满 10000/);
  assert.doesNotMatch(req.prompt, /金额单位为分|交付自测通过|本地未保存内容|申请读取 README|review note/);
  assert.equal(req.model.id, 'analyst');
  for (const invalid of [['1', '2', '3', '4'], ['多\n行'], ['例'.repeat(101)], [{ action: 'run' }]]) {
    await mock(invalid);
    await click('#extractFacts');
    await state(/格式不正确/);
    assert.equal(await $('#candidates input').count(), 0);
  }
  await mock([]);
  await click('#extractFacts');
  await state(/未找到/);
  await mock(['<img src=x>', '<img src=x>']);
  await click('#extractFacts');
  await state(/核对候选/);
  assert.equal(await $('#candidates img').count(), 0);
  assert.equal(await $('#candidates input').count(), 1);
  await $('#extractText').fill('满 10000 分减 1000 分。金额字段使用整数。 ');
  assert.equal(await $('#candidates input').count(), 0);
  await mock(['满 10000 分减 1000 分。', '金额字段使用整数。']);
  await click('#extractFacts');
  await state(/核对候选/);
  assert.equal(await $('#candidates input:checked').count(), 0);
  await click('#appendFacts');
  await state(/请先勾选/);
  await $('#candidates input').first().check();
  await page.setViewportSize({ width: 390, height: 780 });
  await $('#memory').evaluate((n) => n.scrollIntoView({ block: 'start' }));
  await shot('bot-memory');
  await click('#appendFacts');
  assert.equal(await $('#memo').inputValue(), original + '\n本地未保存内容\n满 10000 分减 1000 分。');
  assert.equal(await stored(), original);
  await click('#saveMemo');
  await $('#notice')
    .filter({ hasText: /已保存记忆/ })
    .waitFor();
  assert.match(await stored(), /满 10000/);
  await click('#memoryLabel');
  await click('#previousMemo');
  await click('#saveMemo');
  await $('#notice')
    .filter({ hasText: /已保存记忆/ })
    .waitFor();
  assert.equal(await stored(), original);
  await extract();
  await page.evaluate(() => {
    window.hold = true;
    delete window.deliver;
  });
  await click('#extractFacts');
  await page.waitForFunction(() => !!window.deliver);
  await page.evaluate((source) => {
    batches[source].workers[0].attempt++;
    window.hold = false;
    window.deliver();
  }, run.source);
  await state(/来源报告已变化/);
  assert.equal(await $('#candidates input').count(), 0);
  await click('#closeExtract');
  assert.equal(await stored(), original);
};
