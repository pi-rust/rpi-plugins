const kinds = { transfer: '转派原任务', handoff: '转交任务', help: '请求协助', review: '提交复核' };
const permissions = { none: '无工具', read: '只读', edit: '读写' };
const label = (t) => `${t.name} · ${t.title} · ${permissions[t.tools]}`;
const endpoint = (t) => ({ key: t.key, name: t.name, topic: t.topic, title: t.title, tools: t.tools });
const link = (t) => source(t.key, t.topic, t.tools);
const queue = (t) => 'flow.goals.v1:' + link(t);
const current = (c, t) => c.scopes.find((x) => link(x) === link(t));
const phase = (r) =>
  r.returned ? '已退回' : r.done ? '已完成' : r.returning || r.intent ? '待核对' :
  r.delivery ? '待确认交付' : r.answer ? '已答复' : r.accepted ? '已入队' : '待处理';
const singleRecipient = (kind) => kind === 'handoff' || kind === 'transfer';
const timeOk = (n) => Number.isSafeInteger(n) && n > 0 && n <= 8640000000000000;
const batchOk = (id) => typeof id === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(id);
const validAddress = (t) =>
  idOk(t?.key) &&
  (t.topic === '' || idOk(t.topic)) &&
  textOk(t.name) &&
  textOk(t.title) &&
  Object.hasOwn(permissions, t.tools);
function validMail(m) {
  return (
    idOk(m?.id) &&
    Object.hasOwn(kinds, m.kind) &&
    validAddress(m.from) &&
    timeOk(m.created) &&
    textOk(m.text) &&
    (!m.goal || idOk(m.goal)) &&
    (!m.batch || (m.goal && batchOk(m.batch))) &&
    Array.isArray(m.to) &&
    m.to.length >= 1 &&
    m.to.length <= (singleRecipient(m.kind) ? 1 : 3) &&
    m.to.every(
      (r) =>
        validAddress(r) &&
        idOk(r.id) &&
        r.key !== m.from.key &&
        (!r.intent || (r.intent === true && !r.done && !r.answer && !r.accepted)) &&
        (!r.answer || (textOk(r.answer) && timeOk(r.replied))) &&
        (!r.accepted || timeOk(r.accepted)) &&
        (!r.done || timeOk(r.done)) &&
        (!r.reminded || timeOk(r.reminded)),
    ) &&
    new Set(m.to.map((r) => r.key)).size === m.to.length &&
    (m.kind === 'transfer' ? validAssignment(m, m.to[0]) :
      m.to.every((r) => !r.delivery && !r.returning && !r.returned))
  );
}
function validAssignment(m, r) {
  return idOk(m.goal) && !m.batch && textOk(m.task) && bytes(m.text) <= 450 &&
    typeof m.origin === 'string' && /^[0-9a-f]{16}$/.test(m.origin) &&
    (!r.returning || (timeOk(r.returning) && !r.done && !r.answer && r.reason)) &&
    (!r.returned || (timeOk(r.returned) && r.done === r.returned && !r.answer && r.reason)) &&
    (!r.reason || (textOk(r.reason) && bytes(r.reason) <= 450)) &&
    (r.answer ? r.accepted && !r.returned && !r.returning && bytes(r.answer) <= 450 &&
      batchOk(r.delivery?.batch) && /^[0-9a-f]{16}$/.test(r.delivery.rev) &&
      Number.isInteger(r.delivery.count) && r.delivery.count >= 1 && r.delivery.count <= 8 : !r.delivery) &&
    (!r.done || r.returned || r.delivery);
}
async function ledger(c, key = c.key) {
  const data = await get(c, key, null);
  if (data === null) return null;
  if (
    data.project !== c.project ||
    !Array.isArray(data.items) ||
    data.items.length > 12 ||
    !data.items.every(validMail)
  )
    throw Error('协作记录异常，已停止写入。');
  const ids = data.items.flatMap((m) => [m.id, ...m.to.map((r) => r.id)]);
  if (new Set(ids).size !== ids.length) throw Error('协作编号重复。');
  return data;
}
const records = (c) => c.data?.items || [];
async function readQueue(c, t) {
  const q = await get(c, queue(t), null);
  if (q === null) return null;
  if (
    q.project !== c.project ||
    !Array.isArray(q.items) ||
    q.items.length > 12 ||
    !q.items.every(validItem) ||
    new Set(q.items.map((i) => i.id)).size !== q.items.length
  )
    throw Error('目标队列异常，请先核对。');
  return q;
}

async function saveLedger(c, key, before, items) {
  check(c);
  const next = { project: c.project, items };
  if (items.length > 12 || !items.every(validMail))
    throw Error('每项目最多 12 条协作，请先整理已完成记录。');
  // Reserve enough space to close all open threads and resolve pending receipts.
  const reserve = items.reduce((total, m) => total + m.to.reduce((n, r) => {
    if (r.done) return n;
    if (m.kind !== 'transfer') return n + (r.intent ? 64 : 32);
    const at = 8640000000000000;
    const full = { ...r, intent: false, returning: at, returned: at, accepted: at, done: at,
      reason: null, answer: '\\'.repeat(450), replied: at,
      delivery: { batch: '0'.repeat(64), rev: '0'.repeat(16), count: 8 } };
    return n + Math.max(0, bytes(JSON.stringify(full)) - bytes(JSON.stringify(r)));
  }, 0), 0);
  if (bytes(JSON.stringify(next)) + reserve > 15360)
    throw Error('协作空间不足，请缩短文字或移除已完成的记录。');
  await commit(c, key, before, next, null);
  check(c);
  return next;
}
