async function projectSnapshot(c, p, active, { inspect, scopes = c.scopes, observed = c.observed } = {}) {
  const sources = new Map(),
    names = [...new Set(p.links.map((r) => r.source))];
  let cursor = 0;
  async function scan() {
    while (active() && cursor < names.length) {
      const name = names[cursor++],
        t = scopes.find((t) => t.name === name);
      if (!t) continue;
      try {
        const s = await projectSource(c, t);
        if (!active()) return;
        sources.set(name, s);
        const batches = p.links
          .filter((r) => r.source === name)
          .map((r) => matchLink(s, r)?.item.batch)
          .filter(Boolean);
        if (!batches.length) continue;
        s.live = await call('flow-state', { source: name });
        if (!active()) return;
        if (batches.includes(s.live?.id)) s.team = await get(c, 'flow.team.v1:' + name, null);
        if (!active()) return;
        if (batches.some((id) => id !== s.live?.id)) {
          const history = await call('flow-state', { source: name, history: true });
          if (!Array.isArray(history) || history.length > 24) throw Error();
          s.history = history;
        }
        if (!active()) return;
        // A slow history or active-batch read must not validate a replaced queue entry.
        const latest = await projectSource(c, t);
        if (canonical([s.items, s.long]) !== canonical([latest.items, latest.long]) ||
            (batches.includes(s.live?.id) && canonical(await get(c, 'flow.team.v1:' + name, null)) !== canonical(s.team)))
          sources.set(name, { t, changed: true });
      } catch (error) {
        if (active())
          sources.set(name, {
            t,
            error: true,
            unlinked: /请先打开专属对话|请重新打开专属对话/.test(error.message),
          });
      }
    }
  }
  await profiles(c);
  await Promise.all([scan(), scan(), scan()]);
  if (!active()) return;
  const mail = await ledger(c, c.project.replace('bots.v1', 'mail.v1'));
  if (!active()) return;
  await profiles(c);
  if (canonical(await readProject(c)) !== canonical(p))
    throw Error('项目计划已在其他窗口更新，请重新读取。');
  const snapshot = summarizeProject(c, p, sources, mail?.items || [], inspect, observed);
  if (inspect) snapshot.mail = mail;
  return snapshot;
}
function summarizeProject(c, p, sources, mail, inspect, observed) {
  const rows = [],
    events = [],
    now = Date.now();
  function log(at, title, body) {
    if (timeOk(at)) events.push({ at, title, body, task: rows.length });
  }
  for (const n of p.notes) log(n.at, '项目决策', n.text);
  for (const [i, r] of p.links.entries()) {
    const s = sources.get(r.source),
      x = projectStep(c, s, r, p.links),
      item = x.item;
    resolveAssignment(x, r, mail);
    checkDependencies(x, r, rows, observed, now);
    inspect?.(x, s, r, c);
    rows.push(x);
    if (!item) continue;
    if (x.delivery) log(x.delivery.at, '已确认转派交付', `${x.delivery.owner} · ${x.delivery.batch}`);
    const prefix = `#${i + 1} · ${brief(s.t)}`;
    if (x.history)
      log(
        x.history.updated,
        prefix + ' · 历史快照',
        `${item.batch} · 已交付 ${x.history.done}/${x.history.total}`,
      );
    if (textOk(x.step?.summary)) log(x.step.at, prefix + ' · 阶段复盘', x.step.summary);
    if (x.step === s.long?.steps.at(-1) && x.step && s.long.advice && x.phase === 'complete')
      log(s.long.at, prefix + ' · 复盘建议', s.long.advice.summary);
    if (item.batch && timeOk(item.workflow?.time))
      log(
        item.workflow.time,
        prefix + ' · 工作流派发',
        `${item.workflow.title} · ${item.batch || '待核对'}`,
      );
    for (const m of mail) {
      for (const dest of m.to) {
        const incoming = link(dest) === r.source && dest.id === item.id && m.text === item.text;
        const outgoing =
          link(m.from) === r.source && m.goal === item.id && (!m.batch || m.batch === item.batch);
        if (!incoming && !outgoing) continue;
        if (incoming && p.links.some((other) => other.source === link(m.from) && other.id === m.goal))
          continue;
        const route = `#${i + 1} · ${m.from.name} → ${dest.name}`;
        log(m.created, route + ' · ' + kinds[m.kind], m.text);
        log(dest.accepted, route + ' · 已接收', dest.title);
        log(dest.replied, route + ' · 已答复', dest.answer);
        log(dest.done, route + ' · 已结束', m.text);
      }
    }
  }
  return { rows, events: events.sort((a, b) => b.at - a.at) };
}
