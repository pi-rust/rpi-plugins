'use strict';
// Lifecycle events prompt a read. Only the project task registry can report the result.
const labels = {idle:'暂无近期记录', running:'运行中', passed:'检查通过', failed:'检查失败',
  error:'执行错误', interrupted:'已中断', timeout:'已超时'};
const runningDelay = 2000, quietDelay = 15000;
function summary(job) {
  if (typeof job?.status !== 'string' || !Object.hasOwn(labels, job.status)) return;
  if (job.status === 'idle') return labels.idle;
  if (typeof job.id !== 'string' || !/^[a-z0-9_-]{1,96}$/i.test(job.id) ||
      (job.code != null && !Number.isInteger(job.code)) ||
      (job.status === 'passed' && job.code !== 0) || (job.status === 'failed' && job.code === 0)) return;
  return labels[job.status] + (job.code == null ? '' : ` · 退出码 ${job.code}`) + ` · ${job.id.slice(0,8)}`;
}
work.on('activate', async ctx => {
  if (!['desktop.tasks.status','desktop.setUiItems','desktop.observeLifecycle'].every(a => ctx.capabilities.includes(a))) return;
  let dirty = true, previous, next = 0;
  ctx.onEvent(({field, value}) => {
    if (field === 'lifecycle' && Array.isArray(value?.events) &&
        value.events.some(e => ['workspace.idle','git.changed','file.saved'].includes(e?.kind))) dirty = true;
  });
  const subscription = await ctx.call('desktop.observeLifecycle', {subscribe:true});
  if (subscription?.subscribed !== true) return;
  while (!ctx.signal.aborted) {
    if (dirty || Date.now() >= next) {
      dirty = false;
      const job = await ctx.call('desktop.tasks.status', {});
      if (ctx.signal.aborted) return;
      const label = summary(job);
      if (label !== previous) {
        const items = label ? [{id:'check-state',component:{kind:'badge',label}}] : [];
        const result = await ctx.call('desktop.setUiItems', {items});
        if (result?.count !== items.length) throw Error('Task card unavailable');
        previous = label;
      }
      next = Date.now() + (job?.status === 'running' ? runningDelay : quietDelay);
    }
    await ctx.sleep(runningDelay);
  }
});
