const assert = require('node:assert/strict');
const panel = require('./panel.cjs');

let listAvailable = false;
let projectsAvailable = true, holdProjects;
const projectDir = '/Users/demo/测试 项目';
let revision = 0;
let job, lastRun, releaseSave;
let failRunRead = false;
let runningReads = 0;
let previousRuns;
const oldRun = { id: 'prior', status: 'succeeded', finishedAt: '2026-12-30T15:10:20Z', stdout: '上一轮的输出' };
const timedOut = { id: 'slow', status: 'timed_out', finishedAt: '2026-12-30T15:15:58Z' };
const nextAt = '2027-02-01T09:00:00Z';
const saveHeld = new Promise(resolve => { releaseSave = resolve; });

panel('job-scheduler', async (action, args) => {
  if (action === 'list-jobs') {
    assert.deepEqual(args, {});
    if (!listAvailable) throw Error('node.jobs.list unsupported by node components');
    return { revision: String(revision), jobs: job ? [{ ...job, nextAt: job.enabled ? nextAt : null }] : [], nextCursor: null };
  }
  if (action === 'list-projects') {
    if (!projectsAvailable) throw Error('node.projects.list unsupported by node components');
    if (holdProjects) await holdProjects;
    if (args.cursor === 1) return { projects: [{ name: '测试项目', path: projectDir, current: false }], nextCursor: null };
    assert.deepEqual(args, {});
    return { projects: [{ name: '工作台', path: '/Users/demo/work', current: true }], nextCursor: 1 };
  }
  if (action === 'get-job') {
    if (args.runId) {
      assert.equal(args.id, job.id);
      return {run: [oldRun, timedOut].find(r => r.id === args.runId)};
    }
    assert.deepEqual(args, { id: job.id });
    if (failRunRead) {
      failRunRead = false;
      throw Error('临时读取失败');
    }
    if (lastRun?.status === 'running' && ++runningReads === 2) {
      lastRun = {
        id: lastRun.id, status: 'succeeded', exitCode: 0,
        stdout: '?? demo.txt\n', stderr: 'fixture diagnostic\n', outputTruncated: true
      };
    }
    return { revision: String(revision), job, previousRuns, nextAt: job.enabled ? nextAt : null, lastRun };
  }

  assert.equal(args.revision, String(revision));
  assert.match(args.requestId, /^[0-9a-f]{32}$/);
  if (action === 'save-job') {
    assert.equal(args.id, job?.id);
    if (!job) await saveHeld;
    job = { id: 'demo', enabled: job?.enabled ?? true, title: args.title, schedule: args.schedule, action: args.action, cwd: args.cwd };
  } else {
    assert.equal(args.id, job.id);
    if (action === 'run-job') {
      lastRun = { id: 'run-1', status: 'running' };
      failRunRead = true;
      return { id: job.id, runId: lastRun.id };
    }
    if (action === 'set-job-enabled') job.enabled = args.enabled;
    if (action === 'delete-job') job = undefined;
  }
  return { id: 'demo', revision: String(++revision) };
}, async ({ page, $, click, wait, calls, theme, snap }) => {
  const writes = () => calls.filter(call => call.action === 'save-job');
  await wait('#feedback', '当前 WorkrPi 节点尚未提供定时任务服务');
  assert(await $('#new-job').isDisabled());
  await wait('#owner', '任务归属：工作台');
  listAvailable = true;
  await click('refresh');
  await wait('#empty', '还没有定时任务');
  await click('new-job');
  assert.equal(await $('#schedule-type').inputValue(), 'daily');
  assert.equal(await $('#hour').inputValue(), '09');
  assert.equal(await $('#minute').inputValue(), '00');
  assert.equal(await $('#workdir').inputValue(), 'default');
  await wait('#workdir-note', '临时目录');
  await $('#title').fill('   ');
  await $('#prompt').fill('保留主题切换前填写的内容');
  await $('#title').press('Enter');
  await $('#title:invalid').waitFor();
  assert.equal(writes().length, 0);
  assert.equal(await $('#title').evaluate(el => el.validationMessage), '请输入任务名称');

  await page.emulateMedia({ colorScheme: 'light' });
  await theme('dark', { '--bg': '#332941ff', '--fg': '#fff8ee', '--extra': '#123123' });
  await $('html[data-theme="dark"]').waitFor();
  assert.equal(await $('body').evaluate(el => getComputedStyle(el).colorScheme), 'dark');
  assert.equal(await $('body').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(51, 41, 65)');
  assert.equal(await $('#prompt').inputValue(), '保留主题切换前填写的内容');
  assert.equal(await $('html').evaluate(el => el.style.getPropertyValue('--extra')), '');
  await theme('light', { '--bg': 'url(invalid)' });
  await $('html[data-theme="light"]').waitFor();
  assert.equal(await $('body').evaluate(el => getComputedStyle(el).backgroundColor), 'rgb(255, 255, 255)');

  await $('#title').fill('工作日项目检查');
  await $('#schedule-type').selectOption('cron');
  await $('#offset').fill('+99:00');
  assert.equal(await $('#offset').evaluate(el => el.validity.patternMismatch), true);
  await $('#offset').fill('+08:00');
  await $('#action-type').selectOption('command');
  await $('#program').fill('git');
  await wait('#workdir-note', '任务所属的项目');
  await $('#workdir').selectOption('custom');
  await $('#cwd').fill('../relative');
  await click('save');
  await $('#cwd:invalid').waitFor();
  assert.equal(writes().length, 0);
  await $('#cwd').fill('/var/tmp/job-work');
  await click('add-argument');
  await $('#arguments textarea').first().fill('status');
  await click('add-argument');
  await $('#arguments textarea').nth(1).fill('--short');
  await snap('create');
  await click('add-argument');
  await page.setViewportSize({ width: 280, height: 600 });
  assert(await $('html').evaluate(el => el.scrollWidth <= el.clientWidth));
  assert(await $('#save').evaluate(el => el.getBoundingClientRect().bottom <= innerHeight));
  await page.setViewportSize({ width: 380, height: 790 });
  await $('#title').press('Enter');
  await $('#editor-fields[disabled]').waitFor();
  assert(await $('#program').isDisabled());
  releaseSave();
  await wait('#detail-title', '工作日项目检查');
  assert.deepEqual(writes()[0].arguments.schedule, { type: 'cron', expression: '0 9 * * 1-5', offset: '+08:00' });
  assert.deepEqual(writes()[0].arguments.action.argv, ['git', 'status', '--short', '']);
  assert.equal(writes()[0].arguments.cwd, '/var/tmp/job-work');

  await click('toggle');
  await wait('#detail-enabled', '已暂停');
  assert.equal(await $('#run').isEnabled(), true);
  await click('run');
  await wait('#run-status', '已排队');
  assert(await $('#run').isDisabled());
  await wait('#feedback', '自动刷新失败');
  await click('refresh');
  await wait('#run-status', '运行中');
  await wait('#run-status', '运行成功');
  assert.match(await $('#run-status').textContent(), /退出码 0.*输出已截断/);
  assert.equal(await $('#run-output').textContent(), '?? demo.txt\n');
  assert.equal(await $('#run-stderr').textContent(), 'fixture diagnostic\n');
  assert.equal(calls.filter(call => call.action === 'run-job').length, 1);
  await theme('dark');
  await $('html[data-theme="dark"]').waitFor();
  await snap('run');
  await wait('#history-note', '只保留最近一次运行');
  assert(await $('#run-history').isHidden());
  previousRuns = [timedOut, { ...oldRun, stdout: undefined }];
  lastRun = { id: 'live', status: 'running' };
  await click('refresh');
  await wait('#run-status', '运行中');
  assert(await $('#history-note').isHidden());
  await $('#run-history').selectOption('slow');
  await wait('#run-status', '运行超时');
  await wait('#run-error', '超过执行时限');
  await snap('history');
  assert(await $('#run-output-section').isHidden());
  await $('#run-history').selectOption('prior');
  await wait('#run-output', '上一轮的输出');
  assert(await $('#run').isDisabled());
  await click('refresh');
  await wait('#run-output', '上一轮的输出');
  await $('#run-history').selectOption('');
  await wait('#run-status', '运行中');
  assert(await $('#run-output-section').isHidden());
  lastRun = { id: 'live', status: 'succeeded', stdout: '本轮已完成' };
  await click('refresh');
  await wait('#run-output', '本轮已完成');

  await click('edit');
  assert.equal(await $('#schedule-type').inputValue(), 'cron');
  assert.equal(await $('#workdir').inputValue(), 'custom');
  assert.equal(await $('#cwd').inputValue(), '/var/tmp/job-work');
  await $('#title').fill('已修改的任务');
  await click('save');
  await wait('#detail-title', '已修改的任务');
  await click('detail-back');
  await wait('.job', '已修改的任务');
  await snap('list');
  await $('.job').click();
  await click('delete');
  await click('cancel-delete');
  assert.equal(await $('#confirm').isHidden(), true);
  await click('delete');
  await click('confirm-delete');
  await wait('#empty', '还没有定时任务');
  assert.equal(new Set(calls.flatMap(({ arguments: args }) => args.requestId ? [args.requestId] : [])).size, 5);

  await theme('light');
  await page.setViewportSize({ width: 280, height: 710 });
  await click('new-job');
  await $('#title').fill('每日项目摘要');
  await $('#prompt').fill('整理最近一天的提交记录，汇总项目进展。');
  await $('#workdir').selectOption(projectDir);
  await wait('#workdir-note', projectDir);
  assert(await $('#cwd').isDisabled());
  assert(await $('html').evaluate(el => el.scrollWidth <= el.clientWidth));
  await wait('#dir-scope', '只更改执行目录');
  await snap('daily');
  await $('#hour').selectOption('00');
  await $('#minute').selectOption('05');
  await click('save');
  await wait('#detail-schedule', '每天 00:05 · 中国时间');
  await wait('#detail-cwd', projectDir);
  await wait('#session-note', '临时会话');
  await wait('#owner', '工作台');
  assert.deepEqual(writes().at(-1).arguments.schedule, { type: 'cron', expression: '5 0 * * *', offset: '+08:00' });
  assert.equal(writes().at(-1).arguments.cwd, projectDir);
  await click('detail-back');
  await wait('.job', '每天 00:05');
  await $('.job').click();
  await click('edit');
  await wait('#workdir-note', projectDir);
  assert.equal(await $('#workdir').inputValue(), projectDir);
  assert.equal(await $('#hour').inputValue(), '00');
  assert.equal(await $('#minute').inputValue(), '05');
  await click('cancel');

  let releaseProjects;
  holdProjects = new Promise(resolve => { releaseProjects = resolve; });
  await click('edit');
  await $('#cwd').fill('/custom/edited');
  releaseProjects();
  await $('#projects option').nth(1).waitFor({ state: 'attached' });
  assert.equal(await $('#workdir').inputValue(), 'custom');
  assert.equal(await $('#cwd').inputValue(), '/custom/edited');
  await click('cancel');

  projectsAvailable = false;
  await click('edit');
  await wait('#projects-note', '可自定义目录');
  assert.equal(await $('#cwd').inputValue(), projectDir);
  await $('#workdir').selectOption('default');
  await $('#hour').selectOption('23');
  await $('#minute').selectOption('59');
  await click('save');
  await wait('#detail-schedule', '每天 23:59');
  await wait('#detail-cwd', '临时目录');
  assert.equal(writes().at(-1).arguments.cwd, null);
  assert.equal(writes().at(-1).arguments.schedule.expression, '59 23 * * *');

  await click('edit');
  await $('#schedule-type').selectOption('cron');
  await $('#expression').fill('30 6 * * *');
  await $('#offset').fill('-04:00');
  await click('save');
  await wait('#detail-schedule', '30 6 * * * · UTC-04:00');
  await click('edit');
  assert.equal(await $('#schedule-type').inputValue(), 'cron');
  await $('#schedule-type').selectOption('every');
  await $('#seconds').fill('600');
  await $('#action-type').selectOption('command');
  await $('#program').fill('pwd');
  await click('save');
  await wait('#detail-schedule', '每 10 分钟');
  await wait('#detail-cwd', '当前项目目录');
  assert.equal(writes().at(-1).arguments.cwd, null);
}).catch(error => { console.error(error); process.exitCode = 1; });
