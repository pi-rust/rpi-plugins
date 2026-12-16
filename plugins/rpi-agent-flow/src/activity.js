// Use only the board's filtered snapshot. A missing link is never proof of idleness.
function identity(bot, name, subtitle) {
  const line = node('div', '', 'assignee');
  const initials = bot ? Array.from(bot.name.trim()).slice(0, 2).join('') : '·';
  const mark = spanText(initials, 'avatar');
  mark.setAttribute('aria-hidden', 'true');
  const copy = node('div', '', 'identity');
  appendTo(copy, strongText(name));
  if (subtitle) appendTo(copy, hint(subtitle));
  appendTo(line, mark, copy);
  return line;
}
function presence(c, id, assignments) {
  const states = [];
  for (const x of assignments || c.tasks) {
    const index = c.teams.get(x.team)?.members.indexOf(id) ?? -1;
    if (index >= 0 && x.b?.workers[index]) states.push(x.b.workers[index]);
  }
  const missing = assignments
    ? !states.length
    : c.scopes.some((t) => t.key === id && (t.errors.length || (!t.live && t.status !== '暂无批次')));
  const order = [
    'approval',
    'question',
    'failed',
    'blocked',
    'stopped',
    'running',
    'reconnecting',
    'preparing',
    'waiting',
  ];
  const state = order.find((key) => states.some((w) => w.state === key));
  const unknown = missing || states.some((w) => workerLane(w) === 'unknown');
  const text = state
    ? workerLabels[state]
    : states.some((w) => w.pending)
      ? '操作待确认'
      : unknown
        ? '进度未知'
        : states.length
          ? '已交付'
          : '暂无分工';
  const pill = spanText(text, 'pill presence');
  pill.dataset.tone = state
    ? workerLane({ state })
    : unknown
      ? 'unknown'
      : states.length
        ? 'done'
        : 'unknown';
  return pill;
}
function priorities(c, alerts, threads, exceptions, overdue) {
  const nav = node('nav', '', 'priority');
  ariaLabel(nav, '待处理分类');
  const categories = [
    ['approval', '审批'],
    ['question', '答复'],
    ['problem', '异常'],
    ['late', '逾期'],
    ['mail', '交接'],
    ['review', '核对'],
  ];
  const key = (entry) => (['approval', 'question'].includes(entry.w.state) ? entry.w.state : 'problem');
  const counts = {
    approval: 0,
    question: 0,
    problem: 0,
    late: overdue.length,
    mail: threads.length,
    review: exceptions.length,
  };
  for (const a of alerts) counts[key(a)]++;
  // When a live update resolves the last item, return to all outstanding work.
  if (!counts[c.priority]) c.priority = '';
  const active = categories.filter(([id]) => counts[id]);
  if (active.length > 1 || counts.late) {
    for (const [id, text] of active) {
      const b = button(
        text + ' ' + counts[id],
        () => {
          c.priority = c.priority === id ? '' : id;
          draw(c);
        },
        '',
      );
      b.dataset.priority = id;
      pressed(b, c.priority === id);
      appendTo(nav, b);
    }
  } else c.priority = '';
  return { nav, show: (id) => !c.priority || c.priority === id, key };
}
function jumpToStep(root, index) {
  const part = root.querySelector(`[data-worker-step="${index}"]`);
  if (!part) return;
  for (const step of root.querySelectorAll('[data-worker-step]')) {
    if (step === part) step.setAttribute('aria-current', 'step');
    else step.removeAttribute('aria-current');
  }
  part.focus({ preventScroll: true });
  part.scrollIntoView({ block: 'center' });
}
// A vertical directed graph keeps every position aligned with an ordinary
// keyboard-accessible button. Edges use only validated, one-based dependencies.
function dependencyMap(workers, root) {
  const box = node('div', '', 'dependency-map');
  const svg = (type, props) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', type);
    for (const [name, value] of Object.entries(props)) el.setAttribute(name, String(value));
    return el;
  };
  const drawing = svg('svg', { width: 58, height: workers.length * 40, 'aria-hidden': true });
  appendTo(box, drawing);
  for (const [i, w] of workers.entries()) {
    const y = 20 + i * 40;
    for (const d of w.deps) {
      const start = 20 + (d - 1) * 40,
        bend = 40 - 5 * (i - d + 1);
      const edge = svg('path', {
        d: `M48 ${start} H${bend + 4} Q${bend} ${start} ${bend} ${start + 4} V${y - 4} Q${bend} ${y} ${bend + 4} ${y} H47 M43 ${y - 3} L47 ${y} L43 ${y + 3}`,
        fill: 'none',
        stroke: 'currentColor',
        'stroke-width': 1.4,
      });
      edge.dataset.edge = d + '-' + (i + 1);
      edge.dataset.tone = workerLane(workers[d - 1]);
      appendTo(drawing, edge);
    }
    const dot = svg('circle', { cx: 52, cy: y, r: 4, fill: 'currentColor' });
    dot.dataset.tone = workerLane(w);
    appendTo(drawing, dot);
    const btn = button('', () => jumpToStep(root, i), 'step-link');
    const label = `#${i + 1} ${w.role}`,
      state = w.pending ? '操作待确认' : workerLabels[w.state] || '状态未知';
    const deps = w.deps.map((n) => '#' + n).join('、');
    const name = spanText(label);
    if (deps) appendTo(name, hint(' ← ' + deps));
    appendTo(btn, name, hint(state));
    btn.title = `${label} · ${deps ? '依赖 ' + deps : '无前置'} · ${state}`;
    ariaLabel(btn, btn.title + '，查看分工');
    appendTo(box, btn);
  }
  return box;
}
function executionChart(workers, root) {
  const box = node('div', '', 'duration-chart');
  const valid = (n) => Number.isSafeInteger(n) && n >= 0;
  const seconds = (n) => '+' + (n / 1000).toFixed(2) + ' 秒';
  const span = Math.max(
    1,
    ...workers.flatMap(({ start, end }) =>
      valid(start) && valid(end) && end < start ? [] : [start, end].filter(valid),
    ),
  );
  appendTo(box, hint('相对批次启动时间 · 仅已记录的起止区间显示时长'));
  for (const [i, w] of workers.entries()) {
    const btn = button('', () => jumpToStep(root, i), 'duration');
    const track = spanText('', 'track'),
      mark = spanText('', 'segment');
    const started = valid(w.start),
      ended = valid(w.end),
      both = started && ended && w.end >= w.start;
    const timing = both
      ? `${seconds(w.start)} → ${seconds(w.end)} · 用时 ${((w.end - w.start) / 1000).toFixed(2)} 秒`
      : started && !ended
        ? '开始 ' + seconds(w.start)
        : ended && !started
          ? '结束 ' + seconds(w.end)
          : '暂无可靠时间';
    if (both || started !== ended) {
      mark.style.left = ((started ? w.start : w.end) * 100) / span + '%';
      mark.style.width = (both ? ((w.end - w.start) * 100) / span : 0) + '%';
      mark.dataset.tone = workerLane(w);
      appendTo(track, mark);
    }
    appendTo(
      btn,
      row(spanText(`#${i + 1} ${w.role}`), hint(workerLabels[w.state] || '状态未知')),
      track,
      hint(timing),
    );
    appendTo(box, btn);
  }
  return box;
}
function taskVisuals(c, x, root) {
  const ref = c.path.at(-1),
    workers = x.b.workers;
  const box = sectionBox('', 'task-visuals'),
    nav = node('div', '', 'chart-tabs'),
    body = node('div');
  const options = [
    ['deps', '依赖图'],
    ['duration', '执行时间'],
  ];
  function choose(id) {
    ref.chart = id;
    for (const b of nav.children) pressed(b, b.dataset.chart === id);
    body.replaceChildren(id === 'deps' ? dependencyMap(workers, root) : executionChart(workers, root));
  }
  for (const [id, label] of options) {
    const b = button(label, () => choose(id), '');
    b.dataset.chart = id;
    appendTo(nav, b);
  }
  const first = ['approval', 'question', 'failed', 'blocked', 'stopped']
    .map((state) => workers.findIndex((w) => w.state === state && !w.pending))
    .find((i) => i >= 0);
  const top = row(nav);
  if (first >= 0)
    appendTo(
      top,
      button('定位待处理 #' + (first + 1), () => jumpToStep(root, first)),
    );
  appendTo(box, top, body);
  choose(ref.chart || 'deps');
  return box;
}
