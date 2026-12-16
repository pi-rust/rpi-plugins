// Follow exact receipt IDs. Equal titles alone never connect two conversations.
function transferTasks(c, m, r) {
  const source = c.tasks.find(
    (x) =>
      x.item &&
      x.item.id === m.goal &&
      link(x.t) === link(m.from) &&
      (!m.batch || x.batch === m.batch) &&
      x.title === x.item.text,
  );
  const target =
    r.accepted &&
    c.tasks.find(
      (x) => x.item?.id === r.id && link(x.t) === link(r) && x.title === (m.task || m.text) && x.item.text === (m.task || m.text),
    );
  return { source, target };
}
function transferLinks(c, card, m, r, skip) {
  const { source, target } = transferTasks(c, m, r);
  if (source && source !== skip) appendTo(card, taskLink(c, source, '来源任务 · ' + brief(source.title)));
  if (target && target !== skip) appendTo(card, taskLink(c, target, '接收任务 · ' + brief(target.title)));
}
function transferMap(c, threads) {
  const map = sectionBox('', 'transfer-map');
  appendTo(map, row(titleText('任务流转'), hint(`${threads.length} 条路径`)));
  for (const { x, m, r } of threads) {
    const path = article('', 'transfer-line');
    path.dataset.kind = 'mail';
    const person = (t) => (current(c, t) ? memberLink(c, t.key, t.name) : hint(t.name + ' · 已变更'));
    const route = node('div', '', 'transfer-route');
    appendTo(route, person(m.from), hint(`→ ${kinds[m.kind]} →`), person(r));
    const stops = node('div', '', 'transfer-stops');
    for (const [label, at] of [
      ['发起', m.created],
      ['入队', r.accepted],
      [r.delivery ? '回传交付' : '答复', r.replied],
      ['退回', r.returned],
      ['完成', !r.returned && r.done],
    ]) {
      if (!timeOk(at)) continue;
      const stop = hint(label);
      stop.title = clock(at);
      appendTo(stops, stop);
    }
    appendTo(
      path,
      route,
      taskLink(c, x, brief(m.task || m.text)),
      row(stops, hint(phase(r))),
      hint(clock(r.done || r.replied || r.accepted || m.created)),
    );
    transferLinks(c, path, m, r, x.mail ? null : x);
    const info = block(r.answer ? '查看交接与答复' : '查看交接详情');
    info.dataset.fold = 'transfer:' + r.id;
    appendTo(info, hint(label(m.from) + ' → ' + label(r)), paragraph(m.text, 'body'));
    if (r.answer) appendTo(info, hint('答复 · ' + clock(r.replied)), paragraph(r.answer, 'body'));
    if (!r.done && current(c, m.from) && current(c, r))
      appendTo(
        info,
        button('定位收件箱', () => locateTask(c, r, m, r)),
      );
    appendTo(path, info);
    appendTo(map, path);
  }
  return map;
}
