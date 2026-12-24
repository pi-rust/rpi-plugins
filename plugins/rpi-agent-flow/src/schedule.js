// Deadlines are absolute instants. Convert only at the editor boundary.
const ranks = ['普通', '高', '紧急'];
const localMinute = (ms) =>
  new Date(ms - new Date(ms).getTimezoneOffset() * 60000).toISOString().slice(0, 16);
const rankOf = (i) => ([1, 2].includes(i?.rank) ? i.rank : 0);
const dueOf = (i) => (timeOk(i?.due) && i.due < 253402214400000 ? i.due : 0);

function schedule(x, now) {
  const item = x.item,
    due = dueOf(item),
    rank = rankOf(item);
  if (!due && !rank) return;
  x.overdue =
    !!due &&
    due <= now &&
    !item.ticket &&
    (!item.batch ||
      (x.b &&
        !x.b.checking &&
        !x.b.storage_error &&
        x.title === item.text &&
        ['approval', 'blocked', 'active', 'todo'].includes(x.lane)));
  x.schedule = [rank ? ranks[rank] + '优先' : '', due ? (x.overdue ? '已逾期 ' : '截止 ') + clock(due) : '']
    .filter(Boolean)
    .join(' · ');
}
function compareSchedule(a, b) {
  return (
    Number(!!b.overdue) - Number(!!a.overdue) ||
    rankOf(b.item) - rankOf(a.item) ||
    (dueOf(a.item) || 9e15) - (dueOf(b.item) || 9e15)
  );
}
function badge(card, x) {
  if (x.schedule) appendTo(card, hint(x.schedule, x.overdue ? 'warn' : ''));
}
function progress(workers) {
  const bar = node('progress');
  bar.max = workers.length;
  bar.value = workers.filter((w) => workerLane(w) === 'done').length;
  ariaLabel(bar, '已交付');
  return bar;
}
const deliveryText = (w) => w.deliveryReport ?? w.text;
function reportLink(c, x, w, i) {
  // Fetch only on demand. The board snapshot deliberately omits completed report bodies.
  const show = button('查看交付报告', async () => {
    if (c.scan || c.busy) return message('正在刷新，请稍后再试。');
    show.disabled = true;
    try {
      if (canonical(await profiles(c)) !== canonical(c.bots)) throw Error('成员已变化。');
      check(c);
      const batch = await call('flow-state', { source: link(x.t) });
      check(c);
      const current = batch?.workers?.[i];
      if (!show.isConnected) return;
      if (
        !validBatch(batch) ||
        batch.id !== x.batch ||
        batch.checking ||
        batch.storage_error ||
        current?.state !== 'done' ||
        !Number.isInteger(w.attempt) ||
        current.pending ||
        cleanGoal(batch.goal) !== x.b.goal ||
        current.attempt !== w.attempt ||
        current.end !== w.end ||
        current.session !== w.session ||
        current.role !== w.role ||
        fingerprint(deliveryText(current) ?? null) !== w.receipt
      )
        throw Error('交付已变化，请重新读取。');
      const text = deliveryText(current);
      if (typeof text !== 'string' || !text.trim()) throw Error('暂无交付报告。');
      const box = block('交付报告');
      box.open = true;
      appendTo(box, paragraph(text, 'body'));
      show.replaceWith(box);
    } catch (e) {
      if (show.isConnected) {
        show.disabled = false;
        message(e.message, true);
        show.textContent = '重新核对 · ' + e.message;
      }
    }
  });
  return show;
}
