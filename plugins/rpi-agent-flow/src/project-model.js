// Persist references, not raw prompts, delivery reports, or execution grants.
const projectPlanKey = (c) => c.project.replace('bots.v1', 'portfolio.v1');
const refKey = (r) => r.source + '/' + r.id;
const scoped = (c, name) => c.scopes.find((t) => t.name === name);
const shortTitle = (text) => Array.from(text).slice(0, 48).join('');
function checkedProject(c, p) {
  if (p === null) return p;
  if (
    p?.project !== c.project ||
    !textOk(p.objective) ||
    bytes(p.objective) > 600 ||
    !timeOk(p.updated) ||
    !Array.isArray(p.links) ||
    !p.links.length ||
    p.links.length > 12 ||
    !p.links.every(
      (r, i) =>
        idOk(r?.id) &&
        typeof r.source === 'string' &&
        /^[a-f0-9]{32}(_[a-f0-9]{32})?:(none|read|edit)$/.test(r.source) &&
        typeof r.rev === 'string' &&
        /^[a-f0-9]{16}$/.test(r.rev) &&
        (!Object.hasOwn(r, 'batch') || batchOk(r.batch)) &&
        Array.isArray(r.deps) &&
        r.deps.every((d) => Number.isInteger(d) && d > 0 && d <= i) &&
        new Set(r.deps).size === r.deps.length,
    ) ||
    new Set(p.links.map(refKey)).size !== p.links.length ||
    !Array.isArray(p.notes) ||
    p.notes.length > 20 ||
    !p.notes.every((n) => timeOk(n?.at) && textOk(n.text) && bytes(n.text) <= 360)
  )
    throw Error('项目计划或依赖异常，已停止写入。');
  return p;
}
async function readProject(c) {
  return checkedProject(c, await get(c, projectPlanKey(c), null));
}
async function projectSource(c, t) {
  const items = queueItems(c, await get(c, t.key, null));
  const long = validateLong(c, t, await get(c, 'flow.long.v1:' + t.name, null));
  return projectChoices(t, items, long);
}
function projectChoices(t, items, long) {
  const choices = new Map(items.map((item) => [item.id, { item }]));
  long?.steps.forEach((step, i) => {
    const found = choices.get(step.id),
      prior = i < long.steps.length - 1;
    if (found && found.item.text !== step.text) {
      found.mismatch = true;
      return;
    }
    if (!found && !prior) return;
    if (prior && !batchOk(step.batch)) {
      if (found) found.mismatch = true;
      return;
    }
    choices.set(step.id, { item: found?.item || step, step, prior, number: i + 1 });
  });
  return { t, items, long, choices };
}
function matchLink(s, r) {
  const found = s?.choices?.get(r.id),
    item = found?.item;
  if (
    !item ||
    found.mismatch ||
    fingerprint(item.text) !== r.rev ||
    (r.batch && item.batch !== r.batch) ||
    (found.step?.batch && item.batch !== found.step.batch) ||
    (item.batch && [...s.choices.values()].some(({ item: i }) => i.id !== r.id && i.batch === item.batch))
  )
    return null;
  return found;
}
function projectTeam(c, s, b) {
  const receipt = s.team,
    g = Array.isArray(s.t.bot.teams) && s.t.bot.teams.find((g) => g?.id === receipt?.team);
  if (
    receipt?.batch !== b.id ||
    !g ||
    !idOk(g.id) ||
    !textOk(g.name) ||
    !Array.isArray(g.members) ||
    g.members.length < 2 ||
    g.members.length !== b.workers.length ||
    canonical(g.members) !== canonical(receipt.members) ||
    new Set(g.members).size !== g.members.length ||
    !g.members.every((k, i) => c.bots.some((bot) => bot.key === k && bot.name === b.workers[i]?.role))
  )
    return '';
  return g.name;
}
// A startup plan covers its successive milestones. Hand-selected plans may
// intentionally refer to just one stage. Never extend either plan on read.
function missingStage(s, r, links) {
  const first = s?.long?.steps[0];
  if (!first?.starter || first.id !== r.id || !matchLink(s, r)) return;
  const index = s.long.steps.findIndex((step) =>
    !links.some((x) => x.source === r.source && x.id === step.id),
  );
  if (index > 0) return { number: index + 1, step: s.long.steps[index], previous: s.long.steps[index - 1] };
}
function projectStep(c, s, r, links) {
  const issue = (label) => ({ phase: 'risk', label });
  if (!s) return issue('来源成员、专题或工具范围已变化');
  if (s.changed) return issue('检查期间队列或阶段已变化，请重新核对');
  if (s.error)
    return {
      ...issue(s.unlinked ? '请关联来源对话后核对' : '来源读取失败，请重新核对'),
      unlinked: s.unlinked,
    };
  const found = matchLink(s, r);
  if (!found) return issue('原目标已移除、变更或批次关联不唯一');
  const { item, step, prior, number } = found;
  const result = { item, step, number, objective: step ? s.long.objective : null };
  const gap = missingStage(s, r, links);
  if (gap) result.gap = `阶段 ${gap.number} 未关联，请到 Bot 规划 → 项目总览编辑计划`;
  function inspect() {
    if (item.starter && !step) return issue('首阶段跟踪记录已变化，请核对长期目标');
    if (item.take) return issue('接管待办请通过原任务关联，以免重复计数');
    if (item.move) return issue('原任务已转派，请核对收件箱责任链');
    if (item.ticket) return issue('派发回执待核对，勿重复派发');
    if (step && !prior && (s.long.flight || s.long.intent || s.long.problem))
      return issue('阶段复盘或入队回执待核对');
    if (step && !prior && s.long.batch && s.long.batch !== item.batch) return issue('里程碑批次已变化');
    if (!item.batch) return { phase: 'ready', label: '待派发' };
    const b = s.live;
    if (b?.id !== item.batch) {
      const matches = s.history?.filter((h) => h?.id === item.batch) || [],
        h = matches[0];
      if (
        matches.length !== 1 ||
        !timeOk(h.updated) ||
        !Number.isInteger(h.total) ||
        h.total < 1 ||
        h.total > 8 ||
        !Number.isInteger(h.done) ||
        h.done < 0 ||
        h.done > h.total
      )
        return issue('缺少可核对的批次记录');
      result.history = h;
      if (
        prior &&
        step.batch === h.id &&
        timeOk(step.at) &&
        textOk(step.summary) &&
        h.done === h.total &&
        h.waiting === 0 &&
        typeof h.goal === 'string' &&
        (h.goal === item.text || h.goal.startsWith(item.text + '\nBot 职责与已确认的项目约定：'))
      )
        return { phase: 'complete', label: '历史交付 · 已复盘' };
      return issue(`历史快照 ${h.done}/${h.total} · 需人工核对`);
    }
    const record =
      step && !prior ? { ...s.long, closed: false } : { steps: [{ id: item.id, text: item.text }] };
    const m = milestone(record, [item], b, '未关联');
    if (m.stop) return issue(m.label);
    if (b.workers.some((w) => !textOk(w.role) || !Number.isInteger(w.attempt) || w.attempt < 1))
      return issue('分工或尝试记录异常');
    result.team = projectTeam(c, s, b);
    result.people = b.workers.map(
      (w) => `${w.role} · ${w.pending ? '待确认' : states[w.state] || '待核对'}`,
    );
    result.work = b.workers.map((w, i) => {
      const interval =
        Number.isSafeInteger(w.start) && w.start >= 0 && Number.isSafeInteger(w.end) && w.end >= w.start
          ? ` · +${w.start} 至 +${w.end} ms`
          : '';
      return `#${i + 1} ${result.people[i]} · 第 ${w.attempt} 次${interval}`;
    });
    if (s.team?.batch === b.id && !result.team) return issue('团队名单或岗位已变化');
    const owner = step?.starter || item.starter;
    if (owner && (!result.team || owner.team !== s.team.team || owner.roster !== fingerprint(canonical(s.team.members))))
      return issue('首阶段团队回执缺失或名单已变化');
    const v = b.integration?.verification?.status;
    if (b.integration?.error || b.integration?.stale || (v && v !== 'passed' && v !== 'running'))
      return issue('合并或验收异常');
    if (v === 'running') return { phase: 'active', label: '验收中' };
    if (m.stamp) return { phase: 'complete', label: m.label };
    return { phase: 'active', label: m.label };
  }
  return Object.assign(result, inspect());
}
function resolveAssignment(x, ref, mail) {
  if (!x.item?.move) return;
  const m = mail.find((m) => m.kind === 'transfer' && m.id === x.item.move && m.goal === ref.id &&
    assignmentSource(m.from) === ref.source && m.task === x.item.text &&
    m.origin === fingerprint(canonical(assignmentOrigin(x.item))));
  const r = m?.to[0];
  const receipt = r?.done && !r.returned && r.delivery;
  if (receipt) {
    x.assignee = { key: r.key, name: r.name };
    x.phase = 'complete';
    x.label = '转派交付 · 已确认';
    x.delivery = { ...receipt, owner: r.name, at: r.done };
  } else if (r?.accepted && !r.returned && !r.returning) {
    x.assignee = { key: r.key, name: r.name };
    x.phase = 'active';
    x.label = `${r.name} 已接管 · ${r.delivery ? '待确认交付' : '查看转派进度'}`;
  }
}
function checkDependencies(x, r, rows, observed, now) {
  const item = x.item;
  if (observed?.has(refKey(r)) && item && item.batch !== observed.get(refKey(r))) {
    x.phase = 'risk';
    x.replaced = true;
    x.label = '批次回执已变化，请核对来源';
  }
  x.wait = r.deps.filter((d) => rows[d - 1].phase !== 'complete');
  if (x.wait.length) {
    if (x.phase === 'ready') {
      x.phase = 'blocked';
      x.label = '等待前置交付';
    } else {
      x.phase = 'risk';
      x.label += ' · 前置未交付';
    }
  }
  if (timeOk(item?.due) && item.due <= now && ['active', 'blocked', 'ready'].includes(x.phase)) {
    x.phase = 'risk';
    x.label += ' · 已逾期';
    x.late = true;
  }
}
