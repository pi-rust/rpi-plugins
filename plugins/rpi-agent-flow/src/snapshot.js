function validBatch(b) {
  return (
    batchOk(b?.id) &&
    typeof b.goal === 'string' &&
    Array.isArray(b.workers) &&
    b.workers.length > 0 &&
    b.workers.length <= 8 &&
    b.workers.every(
      (w, i) =>
        typeof w?.role === 'string' &&
        typeof w.state === 'string' &&
        Array.isArray(w.deps) &&
        w.deps.every((n) => Number.isInteger(n) && n >= 1 && n <= i),
    )
  );
}
function validRun(r) {
  return (
    batchOk(r?.id) &&
    typeof r.goal === 'string' &&
    Number.isInteger(r.total) &&
    r.total > 0 &&
    r.total <= 8 &&
    Number.isInteger(r.done) &&
    r.done >= 0 &&
    r.done <= r.total &&
    !!clock(r.updated)
  );
}
function validLong(c, t, r) {
  return (
    r?.project === c.project &&
    r.source === link(t) &&
    textOk(r.objective) &&
    Array.isArray(r.steps) &&
    r.steps.length > 0 &&
    r.steps.length <= 6 &&
    r.steps.every(validItem) &&
    new Set(r.steps.map((i) => i.id)).size === r.steps.length
  );
}
function scopes(c) {
  const list = [];
  c.teams = new Map();
  for (const b of c.bots) {
    const tools = b.tools || 'read',
      topics = b.chats || [];
    if (
      !Object.hasOwn(permissions, tools) ||
      topics.length > 5 ||
      new Set(topics.map((t) => t.id)).size !== topics.length ||
      !Array.isArray(b.teams || []) ||
      (b.teams || []).length > 5
    )
      throw Error('请先核对 Bot 配置。');
    for (const team of b.teams || []) {
      if (
        !idOk(team?.id) ||
        !Array.isArray(team.members) ||
        team.members.length > 8 ||
        team.members.length < 2 ||
        new Set(team.members).size !== team.members.length ||
        !team.members.every(idOk)
      )
        throw Error('团队名单异常。');
      c.teams.set(b.key + '/' + team.id, { ...team, owner: b.key, caption: b.name + ' · ' + team.name });
    }
    for (const topic of [{ id: '', title: '主对话' }, ...topics])
      list.push({ name: b.name, key: b.key, topic: topic.id, title: topic.title, tools, model: b.model });
  }
  return list;
}
async function inspect(c, t, force, snapshot) {
  const errors = [],
    s = { ...endpoint(t), model: t.model, items: [], history: [], errors };
  try {
    s.items = (await readQueue(c, s))?.items || [];
  } catch {
    errors.push('队列读取失败');
  }
  check(c);
  try {
    const r = await get(c, 'flow.long.v1:' + link(s), null);
    if (r) {
      if (!validLong(c, s, r)) throw Error();
      s.long = r;
    }
  } catch {
    errors.push('里程碑读取失败');
  }
  check(c);
  const refs = snapshot.plan?.links.filter((r) => r.source === link(s)) || [];
  let batch, receipt;
  const finish = () => {
    if (refs.length) homeData.assess(c, snapshot, s, refs, batch, receipt);
    return s;
  };
  if (!force && t.status === '未关联') {
    s.status = t.status;
    return finish();
  }
  try {
    batch = await call('flow-state', { source: link(s) });
    check(c);
    if (batch !== null && !validBatch(batch)) throw Error();
    // Do not cache arbitrary session details, private prompts or room tokens.
    if (batch) {
      const { id, workers, checking, storage_error, coordinator, integration, automation } = batch;
      s.live = {
        id,
        goal: cleanGoal(batch.goal),
        checking,
        storage_error: !!storage_error,
        coordinator: { busy: coordinator?.busy, error: !!coordinator?.error },
        automation: { active: automation?.active },
        integration: integration && {
          error: !!integration.error,
          stale: integration.stale,
          verification: integration.verification && { status: integration.verification.status },
        },
        workers: workers.map(
          ({ role, state, deps, pending, attempt, session, text, deliveryReport, start, end }) => ({
            receipt: state === 'done' ? fingerprint(deliveryReport ?? text ?? null) : undefined,
            role,
            state,
            deps,
            pending,
            attempt,
            session,
            text:
              state === 'failed' || state === 'question' || state === 'blocked' || state === 'stopped'
                ? text
                : '',
            start,
            end,
          }),
        ),
        inbox: Array.isArray(batch.inbox)
          ? batch.inbox.map(({ index, ms, kind }) => ({ index, ms, kind }))
          : [],
      };
    }
    s.status = batch ? '已关联' : '暂无批次';
  } catch (e) {
    check(c);
    s.status = /请先打开专属对话|请重新打开专属对话/.test(e.message) ? '未关联' : '进度读取失败';
    batch = null;
    return finish();
  }
  if (force || !t.historyAt || Date.now() - t.historyAt > 60000 || s.live?.id !== t.live?.id) {
    try {
      const runs = await call('flow-state', { source: link(s), history: true });
      check(c);
      if (!Array.isArray(runs) || runs.length > 24 || !runs.every(validRun)) throw Error();
      s.history = runs.map((r) => ({ ...r, goal: cleanGoal(r.goal) }));
      s.historyAt = Date.now();
    } catch {
      errors.push('历史读取失败');
    }
  } else {
    s.history = t.history;
    s.historyAt = t.historyAt;
  }
  check(c);
  if (s.live && (snapshot.teams.size || refs.length)) {
    try {
      const saved = await get(c, 'flow.team.v1:' + link(s), null);
      receipt = saved;
      if (saved && saved.batch === s.live.id) {
        const teamId = s.key + '/' + saved.team,
          g = snapshot.teams.get(teamId);
        if (
          g &&
          canonical(g.members) === canonical(saved.members) &&
          g.members.length <= s.live.workers.length &&
          g.members.every((id, i) =>
            snapshot.bots.some((b) => b.key === id && b.name === s.live.workers[i].role),
          )
        )
          s.team = teamId;
        else errors.push('原团队已变化，未归属成员');
      }
    } catch {
      errors.push('团队关联读取失败');
    }
  }
  if (refs.length) {
    try {
      const latest = (await readQueue(c, s))?.items || [];
      if (
        canonical(latest) !== canonical(s.items) ||
        canonical(await get(c, 'flow.long.v1:' + link(s), null)) !== canonical(s.long || null) ||
        (s.live && canonical(await get(c, 'flow.team.v1:' + link(s), null)) !== canonical(receipt))
      )
        throw Error();
    } catch {
      errors.push('项目来源已变化');
    }
    check(c);
  }
  return finish();
}
// Build a snapshot before replacing the old cards. Session links are local to
// this inspector. Reading must never create a conversation or grant access.
async function refresh(c, force = false) {
  if (c !== ctx || c.busy || c.scan || (!force && document.querySelector('dialog'))) return;
  clearTimeout(timer);
  timer = null;
  c.scan = true;
  const status = $('workspaceStatus');
  status.hidden = false;
  status.dataset.state = 'loading';
  status.textContent = c.ready ? '正在更新工作区…' : '正在读取项目成员…';
  busy(true);
  try {
    const bots = await profiles(c);
    check(c);
    const changed = !c.ready || canonical(bots) !== canonical(c.bots);
    const snapshot = { bots, teams: c.teams, scopes: c.scopes };
    if (changed) {
      snapshot.scopes = scopes(snapshot);
      force = true;
    }
    let mail = [],
      error = '';
    try {
      mail = (await ledger(c))?.items || [];
    } catch {
      error = '协作记录读取失败。';
    }
    check(c);

    snapshot.assessments = new Map();
    try {
      snapshot.plan = await homeData.readProject(c);
    } catch {
      error += '项目计划读取失败，请到 Bot 规划核对。';
    }
    check(c);
    const result = [];
    let index = 0,
      finished = 0;
    async function worker() {
      while (index < snapshot.scopes.length) {
        check(c);
        const i = index++;
        result[i] = await inspect(c, snapshot.scopes[i], force, snapshot);
        check(c);
        if (!c.ready || force)
          status.textContent = `核对来源对话 · ${++finished}/${snapshot.scopes.length}`;
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    check(c);
    if (canonical(await profiles(c)) !== canonical(bots)) throw Error('成员配置已变化，请重新读取。');
    check(c);
    if (snapshot.plan && canonical(await homeData.readProject(c)) !== canonical(snapshot.plan)) {
      snapshot.plan = null;
      error += '项目计划已变化，请重新读取。';
    }
    check(c);
    const now = Date.now();
    snapshot.mail = mail;
    const plan = homeData.resolvePlan(c, snapshot, now);
    // A deadline can pass between identical queue snapshots.
    const signature = JSON.stringify([
      result.map((t) => t.items.filter((i) => dueOf(i) && i.due <= now).length),
      bots,
      plan,
      mail,
      error,
      result.map(({ historyAt, ...s }) => s),
    ]);
    c.bots = bots;
    c.teams = snapshot.teams;
    c.scopes = result;
    c.mail = mail;
    c.plan = plan;

    $('toggleNav').hidden = false;
    $('newTask').hidden = !result.length;
    c.error = error;
    c.ready = true;
    if (changed) roster(c);
    if (c.view === 'center' && c.section === 'facts') loadFacts(c);
    if (c.signature === signature && c.memberFacts) await c.memberFacts();
    check(c);
    if (c.signature !== signature) {
      assemble(c, now);
      draw(c, true);
      c.signature = signature;
    }
    $('board').hidden = false;
    $('reload').textContent = '重新读取';
    const partial =
      error || result.some((t) => t.errors.length || t.status === '进度读取失败' || t.status === '未关联');
    status.dataset.state = partial ? 'partial' : 'ready';
    status.textContent = (partial ? '部分进度未知' : '已更新') + ' · ' + time.format(new Date());
    const overdue = c.tasks.filter((x) => x.overdue).length;
    if (overdue) appendTo(status, hint(`项目逾期 ${overdue} · 见需处理`, 'warn'));
  } catch (e) {
    if (c === ctx) {
      status.dataset.state = 'error';
      status.textContent = '工作区未能更新，请重新读取。';
      c.signature = null;
      c.ready = false;
      c.path.length = 0;
      c.returnControl = null;
      renderDetail(c);
      const alert = document.querySelector('dialog [role=alert]');
      if (alert) {
        alert.textContent = '读取失败，请在保存时重试。';
        return;
      }
      $('toggleNav').hidden = $('newTask').hidden = $('board').hidden = true;
      $('reload').textContent = '重试';
      message(e.message || '无法读取项目记录。', true);
    }
  } finally {
    c.scan = false;
    if (c === ctx) {
      busy(false);
      if (c.ready) {
        const live = c.tasks.some((x) => ['active', 'approval'].includes(x.lane));
        timer = setTimeout(
          () => {
            timer = null;
            refresh(c);
          },
          live ? 7000 : 25000,
        );
      }
    }
  }
}
