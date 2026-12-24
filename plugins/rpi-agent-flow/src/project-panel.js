const $ = (id) => document.getElementById(id),
  bytes = (s) => new TextEncoder().encode(s).length;
const randomId = () =>
  Array.from(crypto.getRandomValues(new Uint8Array(16)), (n) => n.toString(16).padStart(2, '0')).join('');
const idOk = (s) => typeof s === 'string' && /^[a-f0-9]{32}$/.test(s);
const textOk = (s) =>
  typeof s === 'string' && s.trim() && bytes(s) <= 900 && !/[\x00-\x08\x0b-\x1f\x7f-\x9f]/.test(s);
const canonical = (v) =>
  JSON.stringify(v, (_, o) =>
    o && typeof o === 'object' && !Array.isArray(o)
      ? Object.fromEntries(
          Object.keys(o)
            .sort()
            .map((k) => [k, o[k]]),
        )
      : o,
  );
const time = new Intl.DateTimeFormat('zh-CN', {
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
});
const formatTime = (v) => (v ? time.format(new Date(v)) : '—');
function node(tag, text = '', cls = '') {
  const el = document.createElement(tag);
  el.className = cls;
  el.textContent = text;
  return el;
}
function message(text = '', error = false) {
  $('result').textContent = text;
  $('result').className = error ? 'error' : '';
}
let port,
  sequence = 0,
  ctx,
  timer;
const pending = new Map();
function call(action, args = {}) {
  // portable-call
  const id = String(++sequence);
  return new Promise((resolve, reject) => {
    const timeout = setTimeout(
      () => {
        pending.delete(id);
        reject(Error('请求超时，请重新读取并核对结果。'));
      },
      // full-timeout
      action === 'plan' ? 300000 : ['bot-open', 'flow-start'].includes(action) ? 120000 : 15000,
    );
    pending.set(id, { resolve, reject, timeout });
    port.postMessage({ type: 'call', id, action, arguments: args });
  });
}
function check(c) {
  if (ctx !== c) throw Error('项目已切换。');
}
async function get(c, key, empty) {
  // portable-team
  check(c);
  const result = await call('bots-get', { key });
  check(c);
  if (!result || typeof result.found !== 'boolean') throw Error('无法读取插件存储。');
  return result.found ? result.value : empty;
}
async function commit(c, key, before, after, empty) {
  if (bytes(JSON.stringify(after)) > 15360) throw Error('存储超过 15 KiB，请精简待办或计划。');
  if (canonical(await get(c, key, empty)) !== canonical(before))
    throw Error('其他窗口已修改数据，请重新读取。');
  check(c);
  const result = await call('bots-set', { key, value: after });
  check(c);
  if (!result.stored || canonical(await get(c, key, empty)) !== canonical(after))
    throw Error('写入未确认，请重新读取。');
}
const profileKey = (w) =>
  w?.connected && w.local === true && w.project?.id
    ? JSON.stringify(['bots.v1', w.nodeId || 'local', w.project.id])
    : '';
const source = (bot, topic, tools) => bot + (topic ? '_' + topic : '') + ':' + tools;
async function profiles(c) {
  const list = await get(c, c.project, []);
  if (
    !Array.isArray(list) ||
    list.length > 8 ||
    list.some((b) => !b?.name || (b.key !== undefined && !idOk(b.key)))
  )
    throw Error('请先在 Bots 中核对成员。');
  const bots = list.filter((b) => b.key);
  if (
    new Set(bots.map((b) => b.key)).size !== bots.length ||
    bots.some(
      (b) =>
        b.chats !== undefined &&
        (!Array.isArray(b.chats) || !b.chats.every((t) => idOk(t?.id) && typeof t.title === 'string')),
    )
  )
    throw Error('Bot 或专题标识异常。');
  if (c.checkProfiles && c.ready) {
    if (canonical(c.bots) !== canonical(bots)) throw Error('成员配置已更新。');
    return c.bots;
  }
  return bots;
}
function validItem(i) {
  return (
    idOk(i?.id) &&
    textOk(i.text) &&
    (i.batch === undefined || (typeof i.batch === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(i.batch))) &&
    (i.ticket === undefined || (!i.batch && idOk(i.ticket))) &&
    (i.move === undefined || (idOk(i.move) && !i.batch && !i.ticket && !i.take)) &&
    (i.take === undefined || idOk(i.take))
  );
}
async function reload() {
  const previous = ctx;
  try {
    const r = await call('workspace', { subscribe: true });
    if (ctx === previous) await load(r.value);
  } catch (e) {
    if (ctx === previous) message(e.message, true);
  }
}
function connect(event) {
  if (
    event.source !== parent ||
    event.data?.type !== 'rpi-component-init' ||
    event.data.protocol !== 1 ||
    event.ports.length !== 1
  )
    return;
  removeEventListener('message', connect);
  port = event.ports[0];
  port.onmessage = ({ data }) => {
    if (data.type === 'theme') {
      if (!['light', 'dark'].includes(data.mode)) return;
      const root = document.documentElement;
      root.dataset.theme = data.mode;
      for (const k of [
        '--bg',
        '--card',
        '--fg',
        '--muted',
        '--line',
        '--accent',
        '--green',
        '--gold',
        '--red',
      ]) {
        const value = data.values?.[k];
        if (/^#[0-9a-f]{8}$/i.test(value)) root.style.setProperty(k, value);
        else root.style.removeProperty(k);
      }
      return;
    }
    if (data.type === 'hostState' && data.field === 'session' && typeof sessionChanged === 'function') {
      sessionChanged(data.value);
      return;
    }
    if (data.type === 'hostState' && data.field === 'workspace') {
      if (profileKey(data.value) !== ctx?.project) load(data.value);
      else $('project').textContent = data.value?.project?.name || '';
      return;
    }
    const req = pending.get(data.id);
    if (!req || data.type !== 'result') return;
    pending.delete(data.id);
    clearTimeout(req.timeout);
    if (data.error) req.reject(Error(data.error));
    else req.resolve(data.value);
  };
  reload();
}
