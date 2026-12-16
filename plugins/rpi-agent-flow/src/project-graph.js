// The stored order is topological. Use fixed-height buttons for keyboard navigation
// and draw each dependency in the gutter, with a separate track per predecessor.
function projectGraph(plan, rows, jump) {
  const box = node('details', '', 'projectGraph'),
    map = node('div'),
    list = node('div'),
    note = node('small');
  box.append(node('summary', '依赖图 · ' + rows.length + ' 项'), map, note);
  const svg = (name, attrs) => {
    const el = document.createElementNS('http://www.w3.org/2000/svg', name);
    for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v);
    return el;
  };
  const drawing = svg('svg', { width: 66, height: 40 * rows.length, 'aria-hidden': true });
  map.append(drawing, list);
  const edges = [];
  map.setAttribute('role', 'group');
  map.setAttribute('aria-label', '选择任务查看前置路径');
  note.setAttribute('aria-live', 'polite');
  function select(i) {
    box.dataset.node = i;
    const path = new Set();
    function trace(n) {
      if (path.has(n)) return;
      path.add(n);
      for (const d of rows[n - 1].wait) trace(d);
    }
    trace(i + 1);
    [...list.children].forEach((b, k) => {
      b.setAttribute('aria-pressed', k === i);
      b.classList.toggle('upstream', k !== i && path.has(k + 1));
    });
    for (const [edge, d, n] of edges) {
      const active = path.has(n) && rows[n - 1].wait.includes(d);
      edge.classList.toggle('hot', active);
      if (active) drawing.append(edge);
    }
    const x = rows[i];
    note.textContent =
      `#${i + 1} ${x.label} · ` +
      (path.size > 1
        ? '未满足的上游 ' +
          [...path]
            .slice(1)
            .map((n) => '#' + n)
            .join('、')
        : '没有未满足的前置');
    show.onclick = () => jump(i);
  }
  const show = node('button', '定位所选任务');
  box.append(show);
  rows.forEach((x, i) => {
    const y = i * 40 + 20,
      task = plan.links[i];
    for (const d of task.deps) {
      const top = d * 40 - 20,
        left = 5 * d;
      const edge = svg('path', {
        d: `M60 ${top} H${left} V${y} H55 m-4 -3 l4 3 -4 3`,
        fill: 'none',
        stroke: 'currentColor',
      });
      drawing.append(edge);
      edges.push([edge, d, i + 1]);
    }
    const label = `#${i + 1} ${x.item?.text || '需核对'}`,
      b = node('button');
    b.append(node('span', label), node('small', task.deps.length ? '← ' + task.deps.join(',') : '起点'));
    b.title = label + ' · ' + x.label;
    b.setAttribute('aria-label', b.title + ' · 前置 ' + (task.deps.join('、') || '无'));
    b.dataset.phase = x.phase;
    b.onclick = () => select(i);
    list.append(b);
  });
  for (const [i, x] of rows.entries())
    drawing.append(
      svg('circle', { cx: 60, cy: i * 40 + 20, r: 4, fill: 'currentColor', 'data-phase': x.phase }),
    );
  select(
    Math.max(
      0,
      rows.findIndex((x) => x.wait.length),
    ),
  );
  return box;
}
