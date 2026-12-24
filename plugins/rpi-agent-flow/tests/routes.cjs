const assert = require('node:assert/strict');
module.exports = async ({ page, $, click, shot, idle, calls, topic, project, b }) => {
  const nav = $('#routes'),
    detail = $('#detailPane'),
    main = $('#overview'),
    toggle = $('#toggleNav');
  const columns = () =>
    $('#workspace').evaluate((el) => getComputedStyle(el).gridTemplateColumns.split(' ').length);
  async function size(width, height = 812) {
    await page.setViewportSize({ width, height });
    assert.ok(
      await $('body').evaluate(
        (el) =>
          el.scrollWidth <= innerWidth &&
          ['overview', 'routes', 'detailPane'].every((id) => {
            const node = document.getElementById(id);
            return node.scrollWidth <= node.clientWidth + 1;
          }),
      ),
      `overflow at ${width}`,
    );
  }
  await size(310);
  assert.ok(await toggle.isHidden());
  assert.ok(await $('#roster').isHidden());
  await size(859);
  assert.equal(await columns(), 1);
  await size(860);
  assert.equal(await columns(), 2);
  assert.equal(await $('#roster [data-open=member]').count(), 3);
  await $('#query').fill('满减边界');
  await click('[data-kind=approval] [data-open=task]');
  await size(860);
  assert.equal(await columns(), 3);
  const [left, center, right] = await Promise.all([nav, main, detail].map((x) => x.boundingBox()));
  assert.ok(left.x + left.width < center.x && center.x + center.width < right.x);
  await click('[data-chart=duration]');
  await click('#toggleNav');
  assert.equal(await columns(), 2);
  assert.ok(await nav.isHidden());
  assert.equal(await toggle.getAttribute('aria-expanded'), 'false');
  await size(859);
  assert.ok(await main.isHidden());
  assert.ok(await nav.isHidden());
  await size(310);
  assert.equal(await $('[data-chart=duration]').getAttribute('aria-pressed'), 'true');
  await click('#returnDetail');
  assert.ok(await nav.isVisible());
  assert.equal(await $('#query').inputValue(), '满减边界');
  await size(1160);
  assert.ok(await nav.isHidden());
  assert.equal(await columns(), 1);
  await click('#toggleNav');
  assert.equal(await columns(), 2);
  await click('#reset');
  const member = $(`#roster [data-identity="${b}"]`);
  await member.click();
  assert.match(await detail.innerText(), /测试工程师/);
  assert.equal(await member.getAttribute('aria-current'), 'true');
  await require('./theme.cjs')(page, $, () => shot('routes-member'));
  await click('#returnDetail');
  assert.ok(await member.evaluate((el) => document.activeElement === el));
  await member.click();
  await size(860, 420);
  await nav.evaluate((node) => (node.scrollTop = node.scrollHeight));
  assert.ok(await nav.evaluate((node) => node.scrollTop > 0));
  await page.evaluate((t) => live[t].workers[0].attempt++, topic);
  await click('#reload');
  await idle();
  assert.ok(await nav.evaluate((node) => node.scrollTop > 0));
  await size(1160);
  await click('[data-view=tasks]');
  assert.ok(await detail.isHidden());
  await click('[data-section=teams]');
  assert.equal(await $('[data-view=center]').getAttribute('aria-pressed'), 'true');
  assert.equal(await $('[data-section=teams]').getAttribute('aria-pressed'), 'true');
  await click('[data-section=action]');
  await page.evaluate((k) => {
    values[k][1].name = '很长的名字'.repeat(18);
    values[k][1].ability.role = '工程师'.repeat(20);
  }, project);
  await click('#reload');
  await idle();
  await size(860);
  await click('#toggleNav');
  await page.evaluate(() => change('another'));
  await $('.empty-workspace').waitFor();
  assert.equal(await $('#roster button').count(), 0);
  assert.equal(await toggle.getAttribute('aria-expanded'), 'true');
  assert.equal(await $('[data-section=action] strong').innerText(), '0');
  assert.deepEqual(await calls(), []);
  assert.equal(await page.evaluate(() => calls.some((c) => c.action === 'bots-set')), false);
  console.log(
    'Navigation and roster, 310/859/860/1160 layouts, scroll, collapse, refresh and project isolation passed',
  );
};
