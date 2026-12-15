const $ = id => document.getElementById(id);
const bytes = text => new TextEncoder().encode(text).length;
const message = (text, error = false) => {
  $('message').textContent = text;
  $('message').classList.toggle('error', error);
};
const pending = new Map();
let port, sequence = 0;
function call(action, args = {}, timeout = 30000) {
  return new Promise((resolve, reject) => {
    if (!port) return reject(Error('面板已断开，请重新打开。'));
    if (pending.size >= 8) return reject(Error('请求过多，请稍后重试。'));
    if (bytes(JSON.stringify(args)) > 16384) return reject(Error('请求超过 16 KiB，请减少内容。'));
    const id = String(++sequence);
    const timer = setTimeout(() => {
      pending.delete(id);
      reject(Error('请求超时，结果未知。请核对后再操作。'));
    }, timeout);
    pending.set(id, {resolve, reject, timer});
    try { port.postMessage({type:'call', id, action, arguments:args}); }
    catch (error) { clearTimeout(timer); pending.delete(id); reject(error); }
  });
}
async function draft(text) {
  if (!text.trim() || bytes(text) > 4096) throw Error('草稿须为 1–4096 字节。');
  const result = await call('draft', {text});
  if (result?.inserted !== true) throw Error('未确认写入，请检查当前草稿。');
  message('已追加到当前草稿，请核对后发送。');
}
function theme(data) {
  if (!['dark','light'].includes(data.mode)) return;
  const root = document.documentElement;
  root.dataset.theme = data.mode;
  for (const name of ['bg','card','fg','muted','line','accent','red','green','gold']) {
    const key = '--' + name, value = data.values?.[key];
    if (/^#[a-f0-9]{6}([a-f0-9]{2})?$/i.test(value)) root.style.setProperty(key, value);
    else root.style.removeProperty(key);
  }
}
const handshake = setTimeout(() => message('未连接到 WorkrPi，请检查宿主版本并重开面板。', true), 8000);
function connect(event) {
  if (event.source !== parent || event.data?.type !== 'rpi-component-init' ||
      event.data.protocol !== 1 || event.ports.length !== 1) return;
  removeEventListener('message', connect);
  clearTimeout(handshake);
  port = event.ports[0];
  port.onmessage = ({data}) => {
    if (data?.type === 'theme') return theme(data);
    if (data?.type === 'hostState') return window.dispatchEvent(new CustomEvent('panelstate',{detail:data}));
    if (data?.type !== 'result') return;
    const request = pending.get(data.id);
    if (!request) return;
    clearTimeout(request.timer);
    pending.delete(data.id);
    if (typeof data.error === 'string') request.reject(Error(data.error));
    else request.resolve(data.value);
  };
  message('');
  Promise.resolve().then(start).catch(error => message(error.message, true));
}
addEventListener('message', connect);
addEventListener('pagehide', () => {
  clearTimeout(handshake);
  port?.close();
  port = null;
  for (const req of pending.values()) {
    clearTimeout(req.timer);
    req.reject(Error('面板已关闭。'));
  }
  pending.clear();
}, {once:true});
parent.postMessage({type:'rpi-component-ready',protocol:1}, '*');
