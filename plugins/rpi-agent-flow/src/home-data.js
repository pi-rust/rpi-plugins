// Use the same plan and delivery rules as the planning and report panels.
// Only keep a verdict. Raw batches never become part of the workspace snapshot.
function assess(c, snapshot, scope, refs, batch, receipt) {
  const t = { name: link(scope), bot: snapshot.bots.find((b) => b.key === scope.key), title: scope.title };
  let s;
  try {
    const long = validateLong(c, t, scope.long || null);
    s = projectChoices(t, scope.items, long);
    s.history = scope.history;
    s.live = batch;
    s.team = receipt;
  } catch {
    s = { error: true };
  }
  for (const ref of refs) {
    const issue = scope.errors.some((e) => e !== '历史读取失败') || s.error;
    const x = projectStep(snapshot, issue ? { error: true } : s, ref, refs);
    if (!issue && x.item?.batch && !batch && scope.status === '未关联') x.label = '请先关联来源对话';
    snapshot.assessments.set(refKey(ref), x);
  }
}
function resolvePlan(c, snapshot, now) {
  const p = snapshot.plan;
  if (!p) return null;
  if (c.planIdentity !== canonical(p.links)) {
    c.observed = new Map();
    c.planIdentity = canonical(p.links);
  }
  const rows = [];
  for (const r of p.links) {
    const x = snapshot.assessments.get(refKey(r)) || projectStep(snapshot, null, r);
    resolveAssignment(x, r, snapshot.mail || []);
    checkDependencies(x, r, rows, c.observed, now);
    if (x.item?.batch && !c.observed.has(refKey(r))) c.observed.set(refKey(r), x.item.batch);
    rows.push({
      ref: r,
      n: rows.length + 1,
      phase: x.phase,
      label: x.label,
      gap: x.gap,
      wait: x.wait,
      team: x.assignee?.name || x.team,
      title: !x.replaced && x.item?.text,
      history: x.history?.updated,
      summary: x.phase === 'complete' && x.step?.summary,
    });
  }
  return { objective: p.objective, rows, updated: p.updated };
}
