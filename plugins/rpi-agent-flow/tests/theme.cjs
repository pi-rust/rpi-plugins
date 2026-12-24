// Drive the real bridge with full theme payloads, including two light presets.
const assert = require('node:assert/strict');
module.exports = async (page, find, shot) => {
  const root = find('html');
  const apply = async (mode, colors = []) => {
    const values = Object.fromEntries(
      ['--bg', '--card', '--fg', '--muted', '--line', '--accent', '--red', '--green', '--gold']
        .slice(0, colors.length)
        .map((key, i) => [key, colors[i]]),
    );
    await page.evaluate((theme) => workInspectorPanelTheme(JSON.stringify(theme)), { mode, values });
    await find(`html[data-theme=${mode}]`).waitFor();
    await root.evaluate(
      (el, bg) =>
        new Promise((resolve, reject) => {
          const timer = setTimeout(() => reject(Error('theme was not applied')), 1200);
          function check() {
            if (el.style.getPropertyValue('--bg') !== bg) return requestAnimationFrame(check);
            clearTimeout(timer);
            resolve();
          }
          check();
        }),
      colors[0] || '',
    );
    assert.equal(await root.evaluate((el) => getComputedStyle(el).colorScheme), mode);
    for (const [key, value] of Object.entries(values))
      assert.equal(await root.evaluate((el, k) => el.style.getPropertyValue(k), key), value);
  };
  await apply('light', ['#ffffffff', '#f2f2f2ff', '#202020ff', '#6b6b6bff', '#e3e3e3ff', '#202020ff']);
  await apply('light', ['#fff8edff', '#f4eadaff', '#362922ff', '#68574bff', '#d6cabcff', '#875b30ff']);
  assert.equal(
    await find('body').evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgb(255, 248, 237)',
  );
  await apply('dark', [
    '#191919ff',
    '#2c2c2cff',
    '#eeeeeeff',
    '#aaaaaaff',
    '#373737ff',
    '#b6d5ffff',
    '#ff9288ff',
    '#5dd8b6ff',
    '#f2c56eff',
  ]);
  assert.equal(
    await find('button.primary')
      .first()
      .evaluate((el) => getComputedStyle(el).backgroundColor),
    'rgb(238, 238, 238)',
  );
  if (shot) await shot();
  await apply('light');
  assert.equal(await root.evaluate((el) => el.style.getPropertyValue('--accent')), '');
};
