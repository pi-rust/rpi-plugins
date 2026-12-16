function workerLane(w) {
  if (w.state === 'approval') return 'approval';
  if (['question', 'failed', 'blocked', 'stopped'].includes(w.state)) return 'blocked';
  if (w.state === 'cancelled' || !Object.hasOwn(workerLabels, w.state) || w.state === 'unknown')
    return 'unknown';
  if (w.pending || ['running', 'preparing', 'reconnecting'].includes(w.state)) return 'active';
  return w.state === 'done' ? 'done' : 'todo';
}
function batchLane(b) {
  const states = b.workers.map(workerLane);
  if (states.includes('approval')) return 'approval';
  if (states.includes('blocked') || b.storage_error || b.coordinator?.error || b.integration?.error)
    return 'blocked';
  if (states.includes('unknown') || b.integration?.stale) return 'unknown';
  if (
    b.checking ||
    b.coordinator?.busy ||
    b.automation?.active ||
    b.integration?.verification?.status === 'running' ||
    states.includes('active')
  )
    return 'active';
  if (states.includes('todo')) return 'todo';
  if (b.integration?.verification && b.integration.verification.status !== 'passed') return 'blocked';
  return 'done';
}
// Each batch is counted once. Queue and milestone references decorate its
// card. A recipient's accepted queue record absorbs the matching request.
function assemble(c, now) {
  const tasks = [],
    events = [],
    goals = new Map(),
    index = new Map(),
    batches = new Map();
  function add(t, title, lane, extra = {}) {
    const x = {
      t,
      title,
      lane,
      people: new Set([t.key]),
      topics: new Set([link(t)]),
      goals: new Set(),
      notes: [],
      ...extra,
    };
    tasks.push(x);
    return x;
  }
  function tag(x, t, id, title) {
    const key = targetId(t, id);
    goals.set(key, caption(t) + ' · ' + brief(title));
    x.goals.add(key);
    index.set(key, x);
  }
  function event(x, at, what, body) {
    if (clock(at)) events.push({ x, at, what, body });
  }
  for (const s of c.scopes) {
    const b = s.live;
    if (b) {
      const x = add(s, b.goal, batchLane(b), { batch: b.id, b, team: s.team });
      batches.set(targetId(s, b.id), x);
      if (s.team) for (const id of c.teams.get(s.team).members) x.people.add(id);
      if (b.checking) x.notes.push('正在核对批次');
      if (b.storage_error) x.notes.push('批次保存失败，请保留来源窗口');
      if (b.coordinator?.error) x.notes.push('协调者复核异常');
      if (b.coordinator?.busy) x.notes.push('协调者正在复核');
      if (b.integration?.stale) x.notes.push('分工已变化，请重新试合并');
      if (b.integration?.error) x.notes.push('试合并异常');
      const v = b.integration?.verification;
      if (v)
        x.notes.push(
          '验收 · ' +
            ({ running: '进行中', passed: '通过', failed: '失败', changed: '目录已变化', timeout: '超时' }[
              v.status
            ] || '未完成'),
        );
    }
    for (const i of s.items) {
      const id = i.batch && targetId(s, i.batch);
      const x =
        batches.get(id) || add(s, i.text, i.batch || i.ticket ? 'unknown' : i.move ? 'blocked' : 'todo', { batch: i.batch });
      if (id) batches.set(id, x);
      tag(x, s, i.id, i.text);
      if (x.item === undefined) x.item = i;
      else x.item = null; // Ambiguous batch receipt. Do not pick a goal for the user.
      if (x.b && x.title !== i.text) {
        x.notes.push('目标文字与批次不一致，请核对原记录');
        if (x.lane === 'done') x.lane = 'unknown';
      }
      if (i.move) x.notes.push('原任务已锁定 · 请核对转派责任链');
      if (i.ticket) x.notes.push('派发回执待核对，请勿重复派发');
      if (i.batch && !x.b)
        x.notes.push(s.status === '已关联' ? '非当前批次 · 进度未知' : s.status + ' · 进度未知');
    }
    if (b) {
      const x = batches.get(targetId(s, b.id));
      if (!x.goals.size) tag(x, s, 'run-' + b.id, x.title);
    }
    for (const h of s.history) {
      const key = targetId(s, h.id),
        title = cleanGoal(h.goal);
      const x = batches.get(key) || {
        t: s,
        title,
        batch: h.id,
        goals: new Set(),
        people: new Set([s.key]),
        topics: new Set([link(s)]),
      };
      batches.set(key, x);
      if (!x.goals.size) tag(x, s, 'run-' + h.id, title);
      const summary = `历史快照 · 已交付 ${h.done}/${h.total}`;
      if (!x.b && x.notes) x.notes.push(summary + ' · ' + formatTime(h.updated));
      event(x, h.updated, '批次更新', summary);
    }
    const r = s.long;
    if (r) {
      const objective = targetId(s, 'long');
      goals.set(objective, '长期 · ' + brief(r.objective));
      for (const [n, i] of r.steps.entries()) {
        const last = n === r.steps.length - 1;
        let x = index.get(targetId(s, i.id));
        if (!x && !last && i.batch) x = batches.get(targetId(s, i.batch));
        if (!x) {
          x = {
            t: s,
            title: i.text,
            people: new Set([s.key]),
            topics: new Set([link(s)]),
            goals: new Set(),
            batch: i.batch || r.batch,
          };
          if (last && !r.closed) {
            x = add(s, i.text, 'unknown', { batch: r.batch });
            x.notes.push('原队列记录不可用');
          }
          tag(x, s, i.id, i.text);
        }
        x.goals.add(objective);
        const step = '里程碑 ' + (n + 1) + ' · ' + r.objective;
        if (x.notes) x.notes.push(step + (last && r.closed ? ' · 已结束跟踪' : ''));
        if (!last) event(x, i.at, '里程碑复盘', step + '\n' + (i.summary || ''));
        else {
          if (r.at)
            event(
              x,
              r.at,
              r.advice ? '复盘建议' : '复盘记录',
              step + '\n' + (r.advice?.summary || r.problem || '请核对复盘回执'),
            );
          if (!r.closed && x.notes) {
            if (r.flight || r.intent || r.problem) {
              x.notes.push('复盘或入队回执待核对');
              if (x.lane === 'done') x.lane = 'unknown';
            } else if (r.advice && r.batch === x.batch && x.lane === 'done') {
              x.lane = 'review';
              x.notes.push('请在工作台核对里程碑建议');
            }
          }
        }
      }
    }
  }
  for (const m of c.mail) {
    const parent = m.goal && index.get(targetId(m.from, m.goal));
    for (const r of m.to) {
      const dest = current(c, r),
        src = current(c, m.from);
      const found = index.get(targetId(r, r.id));
      let x = found?.notes && found.title === (m.task || m.text) ? found : null;
      if (!x) {
        const lane = r.done
          ? 'done'
          : !dest || !src || r.intent
            ? 'unknown'
            : r.answer
              ? 'review'
              : r.accepted
                ? 'unknown'
                : m.kind === 'review'
                  ? 'review'
                  : 'todo';
        x = add(dest || r, m.task || m.text, lane, { mail: true });
        if (r.accepted && !r.done) x.notes.push('已入队 · 请在收件箱核对执行进度');
      }
      (x.threads ||= []).push({ m, r });
      x.people.add(m.from.key);
      x.topics.add(link(m.from));
      x.notes.push(`${kinds[m.kind]} · ${m.from.name} → ${r.name} · ${phase(r)}`);
      if (!dest || !src) x.notes.push('成员、专题或工具范围已变化');
      if (parent && (!m.batch || parent.batch === m.batch)) {
        for (const id of parent.goals) x.goals.add(id);
        x.originTeam = parent.team;
      }
      if (m.kind === 'transfer' && parent?.item?.move === m.id && r.done && r.delivery) {
        parent.lane = 'done';
        parent.notes.push('转派交付 · 已确认');
      }
      if (m.batch) x.notes.push('来源批次 ' + m.batch);
      if (!x.goals.size) tag(x, r, 'mail-' + m.id, m.text);
      if (!r.done && (r.answer || m.kind === 'review') && x.lane === 'done') x.lane = 'review';
      if (r.intent && x.lane === 'todo') x.lane = 'unknown';
      const route = m.from.name + ' → ' + r.name;
      event(x, m.created, kinds[m.kind], route + '\n' + m.text);
      event(x, r.reminded, '最近提醒', route);
      event(x, r.accepted, '接收入队', route);
      event(x, r.returned, '退回任务', r.reason);
      event(x, r.replied, r.delivery ? '回传交付' : '提交答复', r.name + ' → ' + m.from.name + '\n' + r.answer);
      event(x, r.done, '协作完成', route);
    }
  }
  for (const x of tasks) schedule(x, now);
  c.tasks = tasks;
  c.events = events.sort((a, b) => b.at - a.at);

  options('person', '全部 Bot', new Map(c.bots.map((b) => [b.key, b.name])));
  options('group', '全部团队', new Map([...c.teams].map(([id, g]) => [id, g.caption])));
  options('topic', '全部专题', new Map(c.scopes.map((t) => [link(t), caption(t)])));
  options('goal', '全部目标', goals);
}
