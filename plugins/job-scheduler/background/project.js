'use strict';
// Only the local node can confirm an execution. A stored reminder is not a result.
const reminderKey = 'schedule-reminder-v1', refreshMs = 15000;
const timestamp = ms => new Date(ms).toISOString().slice(0,16).replace('T',' ') + ' UTC';
function reminder(state) {
  const value = state?.value;
  if (state?.found !== true || !Number.isSafeInteger(value?.checkedAt) || value.checkedAt <= 0 ||
      value.checkedAt > Date.now() || !Number.isSafeInteger(value.nextAt) || value.nextAt <= 0 ||
      !Number.isFinite(new Date(value.nextAt).getTime())) return [];
  const due = Date.now() >= value.nextAt;
  const label = `上次同步 ${timestamp(value.checkedAt)} · 计划 ${timestamp(value.nextAt)}`;
  const items = [{id:'schedule-state',component:{kind:'badge',label}}];
  if (due) items.push({id:'schedule-notice',component:{kind:'badge',
    label:`上次记录的计划时间已到（${timestamp(value.nextAt)}），请在时钟面板刷新核对`}});
  return items;
}
const states = {succeeded:'成功',failed:'失败',timed_out:'超时',cancelled:'取消',interrupted:'中断'};
function overview(summary, saved) {
  if (!summary || ![summary.total,summary.active,summary.enabled].every(n=>Number.isSafeInteger(n)&&n>=0) ||
      summary.enabled > summary.total || summary.active > summary.total) return [];
  const {active,total,enabled,latest,nextAt} = summary;
  if (!total) return [];
  const time = nextAt ? Date.parse(nextAt) : NaN;
  const label = `共 ${total} · 启用 ${enabled} · 排队或运行 ${active}` + (Number.isFinite(time)?` · 下次 ${timestamp(time)}`:'');
  const items = [{id:'schedule-state',component:{kind:'badge',label}}];
  const at = latest && Date.parse(latest.at);
  if (Number.isFinite(at) && Object.hasOwn(states,latest.status)) {
    items.push({id:'schedule-notice',component:{kind:'badge',label:`最近结束 ${timestamp(at)} · ${states[latest.status]}`}});
  } else if (saved?.value?.nextAt === time && Date.now() >= time) {
    const notice=reminder(saved)[1];
    if (notice) items.push(notice);
  }
  return items;
}
work.on('activate', async ctx => {
  if (!['desktop.state.get','desktop.setUiItems','desktop.schedules.summary'].every(a => ctx.capabilities.includes(a))) return;
  let previous = '[]';
  while (!ctx.signal.aborted) {
    const state = await ctx.call('desktop.state.get', {key:reminderKey});
    if (ctx.signal.aborted) return;
    const summary=await ctx.call('desktop.schedules.summary',{});
    if (ctx.signal.aborted) return;
    const items=overview(summary,state);
    const current = JSON.stringify(items);
    if (current !== previous) {
      const result = await ctx.call('desktop.setUiItems', {items});
      if (result?.count !== items.length) throw Error('Schedule card unavailable');
      previous = current;
    }
    await ctx.sleep(refreshMs);
  }
});
