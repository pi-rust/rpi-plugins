// Queue holds carry the inbox record ID. The inbox keeps the actor and history.
function assignmentSource(t) {
  return t.key + (t.topic ? '_' + t.topic : '') + ':' + t.tools;
}
function assignmentItem(item, id, thread) {
  const { text, route, refs, rank, due } = item;
  return { id, text, route, refs, rank, due, take: thread };
}
function assignmentOrigin({ move, ...item }) {
  return item;
}
async function checkAssignment(project, source, item, read, equals) {
  if (!item) return;
  if (item.move) throw Error('原任务已锁定，请在 Bot 收件箱核对转派。');
  const fail = () => Error('接管归属未确认或已变化，请在 Bot 收件箱核对。');
  const data = await read(project.replace('bots.v1', 'mail.v1'));
  if (!item.take) {
    if (data?.project === project && Array.isArray(data.items) && data.items.some((m) =>
      m?.kind === 'transfer' && m.from && m.goal === item.id && assignmentSource(m.from) === source &&
      !m.to?.[0]?.done && (m.to?.[0]?.intent || m.to?.[0]?.accepted))) throw fail();
    return;
  }
  const threads = data?.project === project && Array.isArray(data.items)
    ? data.items.filter((m) => m?.id === item.take)
    : [];
  const m = threads[0], r = m?.to?.[0];
  if (threads.length !== 1 || m.kind !== 'transfer' || !Array.isArray(m.to) || m.to.length !== 1 ||
      !m.from || !r?.accepted || r.done || r.returning || r.answer || r.id !== item.id ||
      assignmentSource(r) !== source) throw fail();
  const q = await read('flow.goals.v1:' + assignmentSource(m.from));
  const origins = q?.project === project && Array.isArray(q.items)
    ? q.items.filter((i) => i.id === m.goal)
    : [];
  const original = origins[0];
  const { ticket, batch, workflow, ...target } = item;
  if (origins.length !== 1 || original.move !== m.id || original.batch || original.ticket ||
      original.text !== m.task || !equals(target, assignmentItem(original, r.id, m.id))) throw fail();
}
