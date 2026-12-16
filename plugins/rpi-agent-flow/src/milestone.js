// Pure validation and delivery checks shared by the project views.
const lastStep = (r) => r.steps[r.steps.length - 1];
function parseAdvice(data) {
  if (
    !data ||
    Object.keys(data).sort().join() !== 'summary,tasks' ||
    !textOk(data.summary) ||
    bytes(data.summary) > 480 ||
    !Array.isArray(data.tasks) ||
    data.tasks.length > 3 ||
    !data.tasks.every(
      (x) =>
        x &&
        Object.keys(x).sort().join() === 'role,task' &&
        textOk(x.role) &&
        bytes(x.role) <= 48 &&
        !/[\r\n]/.test(x.role) &&
        textOk(x.task) &&
        bytes(x.task) <= 220,
    )
  )
    throw Error('复盘返回格式异常。');
  return data;
}

function validateLong(c,t,r){
  if (r === null) return null;
  if (
    r.project !== c.project ||
    r.source !== t.name ||
    !textOk(r.objective) ||
    bytes(r.objective) > 600 ||
    !Number.isSafeInteger(r.calls) ||
    r.calls < 0 ||
    !Array.isArray(r.steps) ||
    !r.steps.length ||
    r.steps.length > 6 ||
    !r.steps.every(validItem) ||
    (r.roadmap !== undefined &&
      (!Array.isArray(r.roadmap) ||
        r.roadmap.length + r.steps.length > 6 ||
        !r.roadmap.every(
          (x) =>
            textOk(x?.text) &&
            bytes(x.text) <= 360 &&
            textOk(x.route?.id) &&
            textOk(x.route.title) &&
            Number.isSafeInteger(x.route.version),
        ))) ||
    new Set(r.steps.map((x) => x.id)).size !== r.steps.length ||
    (r.flight && (!idOk(r.flight) || r.advice)) ||
    (r.advice && (!r.batch || !r.stamp)) ||
    (r.intent &&
      (!r.advice ||
        !validItem(r.intent) ||
        r.steps.length === 6 ||
        r.steps.some((x) => x.id === r.intent.id)))
  )
    throw Error('长期目标记录异常，请核对当前项目。');
  if (r.advice) parseAdvice(r.advice);
  return r;
}

function milestone(r, items, b, missing) {
  const step = lastStep(r),
    item = items.find((i) => i.id === step.id);
  const stop = (label) => ({ label, stop: true });
  if (r.closed) return stop('已结束跟踪');
  if (r.intent) return stop('下一阶段入队回执待核对');
  if (!item || step.text !== item.text) return stop('队列记录已移出或变更，请人工核对');
  if (item.ticket) return stop('派发回执待核对，请到 Bots 核对历史');
  if (!item.batch) return r.batch ? stop('批次关联已变更') : { label: '待派发 · 请核对分工' };
  if (!b || b.id !== item.batch) return stop((!b ? missing : '当前批次不匹配') + ' · 进度未知');
  if (
    typeof b.goal !== 'string' ||
    (r.batch && r.batch !== item.batch) ||
    r.steps.some((x) => x.batch === b.id) ||
    !(b.goal === step.text || b.goal.startsWith(step.text + '\nBot 职责与已确认的项目约定：'))
  )
    return stop('目标与批次不匹配');
  if (b.storage_error || b.coordinator?.error) return stop('批次保存或协调者异常，请在来源会话处理');
  if (
    !Array.isArray(b.workers) ||
    !b.workers.length ||
    b.workers.length > 8 ||
    b.workers.some((w) => typeof w?.state !== 'string')
  )
    return stop('未读取到有效的执行记录');
  const help = b.workers.find((w) => needs(w) || w.state === 'cancelled');
  if (help) return stop(`${help.role} · ${states[help.state] || '需核对'}，请人工处理`);
  const done = b.workers.filter((w) => w.state === 'done' && !w.pending).length;
  const label = `已交付 ${done}/${b.workers.length}`;
  if (done !== b.workers.length || b.checking || b.coordinator?.busy || b.automation?.active)
    return { label: label + ' · 执行中' };
  const reports = b.workers.map((w) => [w.role, w.attempt, w.deliveryReport || w.text]);
  if (!reports.every((x) => typeof x[2] === 'string' && x[2].trim()))
    return stop('缺少公开报告，请核对交付');
  const stamp = fingerprint([b.id, b.goal, reports]);
  if (r.advice && r.stamp !== stamp) return stop('交付已变化，旧建议已停用');
  return { label, stamp, reports };
}
