function initBook(w) {
  const project = profileKey(w),
    c = (ctx = { project, key: project.replace('bots.v1', 'facts.v1'), workspace: w });
  $('project').textContent = w?.project?.name || '';
  message();
  for (const el of document.querySelectorAll('textarea,input')) el.value = '';
  for (const el of document.querySelectorAll('button,input,select,textarea')) el.disabled = false;
  $('kind').replaceChildren(...kinds.map((k) => new Option(k, k)));
  if (!project || bytes(project) > 128) throw Error('请连接并选择本机项目。');
  return c;
}
async function action(c, fn) {
  if (c !== ctx || !c.ready || c.busy) return;
  c.busy = true;
  message();
  $('page').inert = true;
  $('page').setAttribute('aria-busy', 'true');
  $('reload').disabled = true;
  try {
    await fn();
  } catch (e) {
    if (ctx === c) message(e.message, true);
  } finally {
    if (c === ctx) {
      c.busy = false;
      $('page').inert = false;
      $('page').setAttribute('aria-busy', 'false');
      $('reload').disabled = false;
    }
  }
}
function ready(c) {
  check(c);
  c.ready = true;
  $('page').hidden = false;
  $('page').inert = false;
  $('page').setAttribute('aria-busy', 'false');
}
function button(title, fn, cls = 'plain') {
  const b = node('button', title, cls);
  b.onclick = () => {
    if (b.isConnected && !ctx.busy) fn();
  };
  return b;
}
function line(...els) {
  const row = node('div', '', 'row between');
  row.append(...els);
  return row;
}
function showSource(s) {
  $('source').textContent = s;
}
function watchPanel() {
  addEventListener('message', connect);
  parent.postMessage({ type: 'rpi-component-ready', protocol: 1 }, '*');
}
