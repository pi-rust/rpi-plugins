const sameAssignment = (a, b) => canonical(a) === canonical(b);
const assignmentNote = (text) => textOk(text) && bytes(text) <= 450;

async function newAssignment(c, from, goal, to, text) {
  if (!goal || !assignmentNote(text)) throw Error('请选择一条待办，并填写 1–450 字节转派说明。');
  const item = c.options.find((i) => i.id === goal);
  const q = await readQueue(c, from);
  const current = q?.items.find((i) => i.id === goal);
  if (!item || item.move || !sameAssignment(item, current)) throw Error('来源目标已变化，请重新选择。');
  await assignable(c, from, item);
  if (records(c).some((m) => m.kind === 'transfer' && m.goal === goal && link(m.from) === link(from) && !m.to[0].done))
    throw Error('原任务已有未结束的转派，请到已发出核对。');
  const m = {
    id: randomId(), kind: 'transfer', from: endpoint(from), goal, task: item.text,
    origin: revisionOf(item), text, created: Date.now(), to: [{ ...endpoint(to), id: randomId() }],
  };
  await store(c, [m, ...records(c)]);
  return m;
}
async function assignable(c, t, item) {
  if (!item || item.batch || item.ticket || item.take || item.starter || item.workflow)
    throw Error('请选择未派发、未接管的普通待办。');
  const long = await get(c, 'flow.long.v1:' + link(t), null);
  if (long !== null && (long.project !== c.project || !Array.isArray(long.steps) ||
      long.intent?.id === item.id || long.steps.some((s) => s?.id === item.id)))
    throw Error('里程碑请在 Bot 规划维护，可另发协助请求。');
}
async function assignmentQueues(c, m, r) {
  if (!current(c, m.from) || !current(c, r)) throw Error('转派成员、专题或工具范围已变化。');
  const from = await readQueue(c, m.from), to = await readQueue(c, r);
  return { from, to, original: from?.items.find((i) => i.id === m.goal), target: to?.items.find((i) => i.id === r.id) };
}
function verifyOrigin(m, item) {
  if (!item || (item.move && item.move !== m.id) || revisionOf(assignmentOrigin(item)) !== m.origin)
    throw Error('原待办或归属已变化，请核对转派。');
}
async function takeAssignment(c, m, r) {
  if (r.done || r.accepted) throw Error('请重新读取转派记录。');
  let q = await assignmentQueues(c, m, r);
  verifyOrigin(m, q.original);
  await assignable(c, m.from, q.original);
  const target = assignmentItem(q.original, r.id, m.id);
  if ((q.target && (!r.intent || !sameAssignment(q.target, target))) || (!q.target &&
      ((q.to?.items.length || 0) >= 12 || q.to?.items.some((i) => !i.batch && i.text === m.task))))
    throw Error('接收队列已满或已有相同待办，请先核对。');
  const next = { project: c.project, items: [...(q.to?.items || []), target] };
  if (!q.target && bytes(JSON.stringify(next)) > 15360) throw Error('接收队列空间不足。');
  if (!r.intent) await update(c, m, r, { intent: true });
  render(c);
  await verify(c);
  if (!q.original.move) {
    await commit(c, queue(m.from), q.from, {
      ...q.from, items: q.from.items.map((i) => i === q.original ? { ...i, move: m.id } : i),
    }, null);
  }
  await verify(c);
  q = await assignmentQueues(c, m, r);
  verifyOrigin(m, q.original);
  if (q.original.move !== m.id || (q.target && !sameAssignment(q.target, target)))
    throw Error('接管记录已变化，请重新读取。');
  if (!q.target) {
    if ((q.to?.items.length || 0) >= 12 || q.to?.items.some((i) => !i.batch && i.text === m.task))
      throw Error('接收队列已变化，请整理后继续接管。');
    await commit(c, queue(r), q.to, { project: c.project, items: [...(q.to?.items || []), target] }, null);
  }
  await verify(c);
  const saved = await assignmentQueues(c, m, r);
  verifyOrigin(m, saved.original);
  if (saved.original.move !== m.id || !sameAssignment(saved.target, target))
    throw Error('接管回执未确认，请重新读取。');
  await update(c, m, r, { intent: false, accepted: Date.now() });
  render(c);
  message('已接管。原任务已锁定，请在接收对话核对待办后另行派发。');
}
async function releaseOrigin(c, m, r) {
  const q = await assignmentQueues(c, m, r);
  if (q.target) throw Error('接收队列仍有原编号，请人工核对。');
  if (q.original?.move === m.id) {
    verifyOrigin(m, q.original);
    await commit(c, queue(m.from), q.from, {
      ...q.from, items: q.from.items.map((i) => i === q.original ? assignmentOrigin(i) : i),
    }, null);
  }
}
async function returnAssignment(c, m, r, reason) {
  if (!assignmentNote(reason)) throw Error('请填写 1–450 字节退回原因。');
  let q = await assignmentQueues(c, m, r);
  if (q.target && (q.original?.move !== m.id || !sameAssignment(q.target, assignmentItem(q.original, r.id, m.id))))
    throw Error('接收任务已派发、待核对或发生变化，无法退回。');
  if (!r.returning) await update(c, m, r, { returning: Date.now(), reason });
  render(c);
  await verify(c);
  q = await assignmentQueues(c, m, r);
  if (q.target) {
    if (q.original?.move !== m.id || !sameAssignment(q.target, assignmentItem(q.original, r.id, m.id)))
      throw Error('接收任务已变化，停止退回。');
    await commit(c, queue(r), q.to, { ...q.to, items: q.to.items.filter((i) => i !== q.target) }, null);
  }
  await verify(c);
  const at = Date.now();
  await update(c, m, r, { intent: false, returning: null, returned: at, done: at, reason });
  await releaseOrigin(c, m, r);
  render(c);
  message('已退回原任务，接收待办已核对。');
}
async function assignmentDelivery(c, m, r) {
  const start = await assignmentQueues(c, m, r);
  verifyOrigin(m, start.original);
  const target = start.target;
  if (start.original.move !== m.id || !target?.batch || target.ticket ||
      start.to.items.filter((i) => i.batch === target.batch).length !== 1)
    throw Error('请先在接收队列核对派发回执。');
  const { batch, workflow, ...item } = target;
  if (!sameAssignment(item, assignmentItem(start.original, r.id, m.id))) throw Error('接管任务已变化。');
  const b = await call('flow-state', { source: link(r) });
  check(c);
  const reports = publicReports(b);
  const status = b?.integration?.verification?.status;
  if (b?.id !== batch || typeof b.goal !== 'string' || !(b.goal === m.task || b.goal.startsWith(m.task + '\nBot 职责与已确认的项目约定：')) ||
      !reports.length || reports.length > 8 || reports.length !== b.workers.length ||
      b.coordinator?.busy || b.coordinator?.error || b.automation?.active || b.integration?.stale ||
      b.integration?.error || (status && status !== 'passed'))
    throw Error('接收批次尚无可核对的完整交付。请核对状态和公开报告。');
  const latest = await assignmentQueues(c, m, r);
  if (!sameAssignment(latest.original, start.original) || !sameAssignment(latest.target, target))
    throw Error('核对期间队列已变化。');
  return {
    receipt: {
      batch, count: reports.length,
      rev: revisionOf([b.goal, status, b.workers.map((w) => [w.session, w.attempt, w.deps]), reports]),
    },
    reports,
  };
}
function assignmentEditor(c, el, r, purpose, submit) {
  const box = node('details'), input = node('textarea');
  const key = purpose + ':' + r.id;
  input.rows = 3;
  input.setAttribute('aria-label', purpose);
  input.value = c.drafts.get(key) || '';
  input.oninput = () => c.drafts.set(key, input.value);
  box.append(node('summary', purpose), input, button(c, '确认' + purpose, async () => {
    await submit(input.value.trim());
    c.drafts.delete(key);
  }, 'primary'));
  el.append(box);
  return box;
}
function renderAssignment(c, m, r) {
  const el = node('section', '', 'thread');
  el.dataset.recipient = r.id;
  const valid = current(c, r) && current(c, m.from);
  const user = $('mailBot').value, sender = c.box === 'out' && user === m.from.key,
    receiver = c.box === 'in' && user === r.key;
  el.append(line(node('strong', r.name + ' · ' + r.title), node('small', phase(r))));
  const path = node('details', '', 'assignment-chain');
  path.append(node('summary', '责任链'), node('small', `${formatTime(m.created)} · ${m.from.name} 请求 ${r.name} 接管`));
  for (const [at, text] of [[r.accepted, r.name + ' 已接管'], [r.replied, r.name + ' 回传交付'],
    [r.returned, '退回给 ' + m.from.name], [r.done && !r.returned, m.from.name + ' 已确认交付']])
    if (at) path.append(node('small', `${formatTime(at)} · ${text}`));
  el.append(path);
  if (r.reason) el.append(node('p', r.reason, 'copy'));
  if (r.answer) el.append(node('small', `批次 ${r.delivery.batch} · ${r.delivery.count} 份公开报告`), node('p', r.answer, 'copy'));
  if (!valid) {
    el.append(node('small', '成员、专题或工具范围已变化，请先核对原配置。', 'error'));
    return el;
  }
  if (r.returned && (sender || receiver)) el.append(button(c, '核对退回回执', async () => {
    await releaseOrigin(c, m, r);
    render(c);
    message('已核对原待办，无需重复退回。');
  }));
  if (r.done) return el;
  el.append(button(c, '打开接收对话', () => openConversation(c, r)));
  if (r.returning) {
    if (sender || receiver) el.append(button(c, '继续核对退回', () => returnAssignment(c, m, r, r.reason)));
    if (receiver && r.accepted) el.append(confirmButton(c, '撤销退回', async () => {
      const q = await assignmentQueues(c, m, r);
      verifyOrigin(m, q.original);
      if (q.original.move !== m.id || q.target?.take !== m.id) throw Error('原接收待办已移除，请继续核对退回。');
      await update(c, m, r, { returning: null, reason: null });
      render(c);
      message('已撤销退回，保留接管记录。');
    }));
    return el;
  }
  if (receiver) {
    if (!r.accepted) el.append(confirmButton(c, r.intent ? '继续核对接管' : '接管原任务', () => takeAssignment(c, m, r)));
    if (!r.answer) assignmentEditor(c, el, r, '退回任务', (reason) => returnAssignment(c, m, r, reason));
    if (r.accepted && !r.answer) el.append(button(c, '起草协助请求', async () => {
      const q = await readQueue(c, r);
      if (!q?.items.some((i) => i.id === r.id && i.take === m.id && !i.ticket))
        throw Error('接收队列已变化，请核对。');
      await compose(c, true, { source: link(r), goal: r.id }, r.id);
      $('kind').value = 'help';
      $('kind').onchange();
      $('request').focus();
    }));
    if (r.accepted) el.append(button(c, '核对公开交付', async () => {
      const reviewed = await assignmentDelivery(c, m, r);
      el.querySelector('[data-delivery]')?.remove();
      const box = assignmentEditor(c, el, r, '回传交付', async (answer) => {
        if (!assignmentNote(answer)) throw Error('请填写 1–450 字节交付摘要。');
        const fresh = await assignmentDelivery(c, m, r);
        if (!sameAssignment(fresh.receipt, reviewed.receipt)) throw Error('公开报告已变化，请重新核对。');
        await update(c, m, r, { answer, replied: Date.now(), delivery: fresh.receipt });
        render(c);
        message('交付摘要已回传，等待来源成员确认。');
      });
      box.dataset.delivery = '';
      box.open = true;
      for (const report of reviewed.reports) {
        const detail = node('details');
        detail.append(node('summary', report.origin), node('p', report.text.slice(0, 4000), 'copy'));
        box.append(detail);
      }
    }));
  }
  if (sender && !r.accepted && !r.intent) el.append(confirmButton(c, '撤回转派请求', () => returnAssignment(c, m, r, '发起人撤回待接管请求。')));
  if (sender && r.answer) el.append(confirmButton(c, '接受交付', async () => {
    const fresh = await assignmentDelivery(c, m, r);
    if (!sameAssignment(fresh.receipt, r.delivery)) throw Error('批次或报告已变化，请由接管成员重新核对。');
    await update(c, m, r, { done: Date.now() });
    render(c);
    message('已确认转派交付，责任链已保留。');
  }));
  return el;
}

async function removeAssignment(c, m, r) {
  if (r.returned) await releaseOrigin(c, m, r);
  else {
    const p = await get(c, c.project.replace('bots.v1', 'portfolio.v1'), null);
    if (p && (p.project !== c.project || !Array.isArray(p.links) ||
        p.links.some((x) => x.source === link(m.from) && x.id === m.goal)))
      throw Error('项目计划仍引用原任务。请保留转派记录。');
    const q = await assignmentQueues(c, m, r);
    if (q.target && (q.target.take !== m.id || q.target.batch !== r.delivery.batch || q.target.ticket))
      throw Error('接收记录已变化，请保留转派回执。');
    if (q.original) {
      verifyOrigin(m, q.original);
      if (q.original.move !== m.id) throw Error('原任务已变化，请保留转派回执。');
      await commit(c, queue(m.from), q.from, { ...q.from, items: q.from.items.filter((i) => i !== q.original) }, null);
    }
  }
  await store(c, records(c).filter((x) => x.id !== m.id));
  render(c);
  message('转派记录已整理。接收批次保留。');
}
