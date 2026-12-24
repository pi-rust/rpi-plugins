// The project summary is unfiltered. Never present a subset as project progress.
function planTask(c, r) {
  if (!r.title) return;
  return c.tasks.find(
    (x) =>
      x.item?.id === r.ref.id &&
      link(x.t) === r.ref.source &&
      x.item.text === r.title &&
      x.title === r.title,
  );
}
function planLine(c, r, prefix = '') {
  const x = planTask(c, r),
    el = sectionBox('', 'plan-line'),
    t = c.scopes.find((t) => link(t) === r.ref.source);
  el.dataset.phase = r.phase;
  const text = prefix + `#${r.n} ${r.title ? brief(r.title) : '待核对'}`;
  appendTo(
    el,
    x ? taskLink(c, x, text) : strongText(text),
    hint([r.team || t?.name, r.label].filter(Boolean).join(' · ')),
  );
  if (r.wait.length) appendTo(el, hint('等待 ' + r.wait.map((n) => '#' + n).join('、')));
  if (!x && t && t.status === '未关联') appendTo(el, chat(c, t));
  if (!x && r.history && r.summary) appendTo(el, hint(clock(r.history) + ' · ' + r.summary));
  return el;
}
function projectNeighbors(c, root, x) {
  const rows = c.plan?.rows;
  const r = rows?.find((r) => planTask(c, r) === x);
  if (!r) return;
  const list = sectionBox('', 'plan-links');
  appendTo(list, titleText(`项目任务 #${r.n}`), hint(r.label));
  for (const n of r.ref.deps) appendTo(list, planLine(c, rows[n - 1], '前置 '));
  for (const next of rows) if (next.ref.deps.includes(r.n)) appendTo(list, planLine(c, next, '下游 '));
  appendTo(root, list);
}
function projectHome(c, { alerts, openThreads, exceptions, overdue, running, pending }) {
  const root = sectionBox('', 'home-summary');
  if (!c.bots.length) return root;
  const plan = c.plan;
  if (plan) {
    const { rows } = plan,
      done = rows.filter((r) => r.phase === 'complete').length,
      bar = node('progress');
    bar.max = rows.length;
    bar.value = done;
    ariaLabel(bar, '项目交付进度');
    const gap = rows.find((r) => r.gap)?.gap;
    const head = row(hint('项目目标'), strongText(gap ? '计划待补齐' : `${done}/${rows.length} 已交付`));
    appendTo(root, head, titleText(plan.objective), gap ? hint(gap) : bar);
    const focus = ['risk', 'ready', 'active', 'blocked']
      .map((phase) => rows.find((r) => r.phase === phase && !r.wait.length))
      .find(Boolean);
    if (focus)
      appendTo(
        root,
        planLine(
          c,
          focus,
          focus.phase === 'risk' ? '先核对 ' : focus.phase === 'ready' ? '下一步 ' : '跟进 ',
        ),
      );
    else if (!gap && done === rows.length) appendTo(root, hint('交付齐全，请在项目报告核对验收与归档。'));
    const planList = block(`项目顺序 · ${rows.filter((r) => r.wait.length).length} 项等前置`);
    planList.dataset.fold = 'project-order';
    appendTo(planList, ...rows.map((r) => planLine(c, r)), hint('依赖仅供核对。编辑计划请打开 Bot 规划。'));
    appendTo(root, planList);
  } else {
    const goals = c.scopes.filter((t) => t.long && !t.long.closed);
    if (goals.length)
      appendTo(
        root,
        row(
          hint('长期目标'),
          button(`查看规划 · ${goals.length}`, () => go('plans')),
        ),
        titleText(goals[0].long.objective),
      );
    else appendTo(root, hint('首次启动可打开 Bot 工作流 → 编排 → 项目启动向导。关联已有任务请到 Bot 规划 → 项目总览。'));
  }
  function go(section) {
    openSection(c, section, section === 'goals' || section === 'messages');
  }
  const stats = node('div', '', 'home-stats');
  for (const [name, count, section] of [
    ['团队', c.teams.size, 'teams'],
    ['待办', pending.length, 'goals'],
    ['执行中', running.length, 'work'],
    ['待交接', openThreads.length, 'messages'],
  ]) {
    const btn = button('', () => go(section));
    btn.dataset.home = section;
    appendTo(btn, strongText(String(count)), hint(name));
    appendTo(stats, btn);
  }
  appendTo(root, stats);
  const leads = new Map();
  function assign(key, x, reason) {
    if (!leads.has(key)) leads.set(key, []);
    leads.get(key).push({ x, reason });
  }
  for (const { owner, x, w } of alerts)
    assign(owner || x.t.key, x, (owner ? '' : '来源跟进 · ') + (workerLabels[w.state] || '核对'));
  for (const { m, r, x } of openThreads)
    assign(r.answer ? m.from.key : r.key, x, r.answer ? '核对答复' : phase(r));
  for (const x of overdue) assign(x.t.key, x, '已逾期');
  for (const x of exceptions) assign(x.t.key, x, lanes[x.lane]);
  if (leads.size) {
    const panel = block(`负责人待办 · ${[...leads.values()].flat().length} 件`);
    panel.dataset.fold = 'home-leads';
    for (const [id, items] of leads) {
      const b = c.bots.find((b) => b.key === id),
        group = sectionBox('', 'lead-items');
      appendTo(
        group,
        row(b ? memberLink(c, id, b.name) : hint('原成员已移除'), hint(items.length + ' 件')),
      );
      for (const { x, reason } of items) appendTo(group, taskLink(c, x, `${reason} · ${brief(x.title)}`));
      appendTo(panel, group);
    }
    appendTo(root, panel);
  }
  return root;
}
