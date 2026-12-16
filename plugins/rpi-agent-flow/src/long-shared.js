const states = {
  approval: '待审批',
  question: '待答复',
  failed: '失败',
  blocked: '依赖阻塞',
  unknown: '需核对',
  stopped: '已停止',
  cancelled: '已取消',
  waiting: '等待中',
  preparing: '准备中',
  reconnecting: '重连中',
  running: '执行中',
  done: '已交付',
};
const needs = (w) =>
  ['approval', 'question', 'failed', 'blocked', 'unknown', 'stopped'].includes(w.state) ||
  !Object.hasOwn(states, w.state);
const running = (w) => w.pending || ['preparing', 'waiting', 'running', 'reconnecting'].includes(w.state);
const access = { none: '无工具', read: '只读', edit: '读写' };
const brief = (t) => t.bot.name + ' · ' + t.title;
function button(text, fn, cls = '') {
  const b = node('button', text, cls);
  b.type = 'button';
  b.onclick = fn;
  return b;
}
function line(...children) {
  const row = node('div', '', 'row between');
  row.append(...children);
  return row;
}
function detail(title, text) {
  const d = node('details');
  d.append(node('summary', title), node('p', text, 'info'));
  return d;
}
function queueItems(c, data) {
  if (data === null) return [];
  if (
    data.project !== c.project ||
    !Array.isArray(data.items) ||
    data.items.length > 12 ||
    !data.items.every(validItem) ||
    new Set(data.items.map((i) => i.id)).size !== data.items.length
  )
    throw Error('目标队列不可用');
  return data.items;
}
