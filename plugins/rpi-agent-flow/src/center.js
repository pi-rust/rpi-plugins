// All counters and links use the board's existing, validated project snapshot.
async function locateTask(c, t, item, recipient) {
  if (c !== ctx || !c.ready || c.busy) return;
  if (c.scan) return message('正在刷新，请稍后再试。');
  clearTimeout(timer);
  c.busy = true;
  busy(true);
  try {
    const p = {
      project: c.project,
      source: link(t),
      id: item.id,
      at: Date.now(),
      type: recipient ? 'mail' : 'goal',
      members: memberRevision(c.bots),
      revision: recipient ? revisionOf(item) : goalRevision(item),
    };
    if (recipient) p.recipient = recipient.id;
    const before = await get(c, focusKey(c), null);
    // Never silently overwrite a different window's still-active selection.
    if (recentFocus(c, before) && canonical(before) !== canonical(c.focus)) {
      showPointer(c, before);
      throw Error('其他窗口已更改定位，请核对后再选择。');
    }
    await focusRecord(c, p);
    check(c);
    await commit(c, focusKey(c), before, p, null);
    check(c);
    showPointer(c, p);
    message(
      '已定位 · 2 分钟内打开或重新读取' +
        (recipient
          ? '「Bot 收件箱」'
          : item.batch
            ? '「Bot 规划」或「Bot 工作流」'
            : '「Bot 规划」「Bot 工作流」或「项目知识」') +
        '。',
    );
  } catch (e) {
    if (ctx === c) message(e.message, true);
  } finally {
    c.busy = false;
    if (ctx === c) refresh(c, true);
  }
}
function showPointer(c, p) {
  clearTimeout(c.focusTimer);
  c.focus = p;
  $('pointer').hidden = !p;
  $('pointed').textContent = p
    ? `${p.type === 'mail' ? '交接' : '目标'}定位 · ${formatTime(p.at + 120000)} 到期`
    : '';
  if (p)
    c.focusTimer = setTimeout(
      () => {
        if (ctx === c && c.focus === p) {
          showPointer(c, null);
          if ($('result').textContent.startsWith('已定位')) message();
        }
      },
      Math.max(0, p.at + 120000 - Date.now()),
    );
}
$('clearPointer').onclick = async () => {
  const c = ctx,
    p = c.focus;
  if (!p || c.busy) return;
  busy(true);
  c.busy = true;
  clearTimeout(timer);
  try {
    await commit(c, focusKey(c), p, null, null);
    check(c);
    showPointer(c, null);
    message('已取消跨面板定位。已载入的内容仍保留。');
  } catch (e) {
    if (ctx === c) {
      const latest = await get(c, focusKey(c), null).catch(() => null);
      if (ctx === c) {
        showPointer(c, recentFocus(c, latest) ? latest : null);
        message(e.message, true);
      }
    }
  } finally {
    c.busy = false;
    if (ctx === c && !c.scan) refresh(c);
  }
};
function center(c, rows, { person, term }) {
  const root = sectionBox();
  root.id = 'center';
  const people = new Map(c.bots.map((b) => [b.key, b.name]));
  const workerRows = [],
    alerts = [],
    threads = [];
  const pending = rows.filter((x) => x.item && !x.item.ticket && !x.item.batch && !x.item.move);
  for (const x of rows) {
    const g = c.teams.get(x.team);
    const goalMatch =
      !term || [x.title, x.batch, x.schedule, caption(x.t)].some((s) => s?.toLowerCase().includes(term));
    for (const [i, w] of (x.b?.workers || []).entries()) {
      const owner = g?.members[i],
        who = people.get(owner) || '未归属 Worker';
      // A related batch may contain other people's approvals and questions.
      if (person && owner !== person) continue;
      if (!goalMatch && ![w.role, who].some((s) => s.toLowerCase().includes(term))) continue;
      const entry = { x, w, i, owner, who };
      workerRows.push(entry);
      if (
        ['approval', 'question', 'failed', 'blocked', 'stopped', 'unknown'].includes(w.state) ||
        !Object.hasOwn(workerLabels, w.state)
      )
        alerts.push(entry);
    }
    for (const { m, r } of x.threads || []) {
      if (person && person !== r.key && person !== m.from.key) continue;
      if (
        !goalMatch &&
        ![m.from.name, r.name, m.text, r.answer || '', kinds[m.kind]].some((s) =>
          s.toLowerCase().includes(term),
        )
      )
        continue;
      threads.push({ x, m, r });
    }
  }
  const overdue = rows.filter((x) => x.overdue && (!person || x.t.key === person));
  const openThreads = threads.filter((t) => !t.r.done);
  const running = workerRows.filter(({ w }) => workerLane(w) === 'active');
  const queue = rows.filter((x) => x.item || x.b || (x.t.long && !x.mail));
  const exceptions = rows.filter(
    (x) =>
      !x.mail &&
      (!person || x.t.key === person) &&
      (x.lane === 'unknown' ||
        x.lane === 'review' ||
        x.b?.storage_error ||
        x.b?.integration?.error ||
        x.b?.coordinator?.error ||
        x.b?.integration?.stale ||
        ['failed', 'timeout', 'changed'].includes(x.b?.integration?.verification?.status)),
  );
  function memberVisible(key) {
    const group = c.teams.get($('group').value);
    if ($('person').value && $('person').value !== key) return false;
    if ($('group').value && group?.owner !== key && !group?.members.includes(key)) return false;
    if ($('topic').value || $('goal').value || $('query').value.trim())
      return rows.some((x) => x.people.has(key));
    return true;
  }
  const view = c.section || 'action';
  routeCounts({
    action: alerts.length + openThreads.length + exceptions.length + overdue.length,
    work: running.length,
    goals: queue.length,
    members: c.bots.filter((b) => memberVisible(b.key)).length,
  });
  const list = sectionBox('', 'center-list');
  const cardFor = (x, state, kind) => {
    const card = article();
    card.dataset.kind = kind;
    appendTo(
      card,
      row(strongText(brief(x.title)), hint(state, 'pill')),
      hint(caption(x.t) + (x.team ? ' · ' + c.teams.get(x.team).name : '')),
    );
    badge(card, x);
    return card;
  };
  function workerCard({ x, w, i, who, owner }) {
    const card = cardFor(x, workerLabels[w.state] || '待核对', w.state);
    const bot = c.bots.find((b) => b.key === owner);
    appendTo(
      card,
      identity(
        bot,
        who === w.role ? `#${i + 1} ${who}` : `${who} · #${i + 1} ${w.role}`,
        bot?.ability?.role,
      ),
    );
    if (w.deps.length)
      appendTo(
        card,
        hint(
          '前置 ' +
            w.deps.map((n) => `#${n} ${workerLabels[x.b.workers[n - 1].state] || '未知'}`).join(' · '),
        ),
      );
    if (w.text) appendTo(card, paragraph(w.text, 'body'));
    const link =
      w.session && !w.pending && !x.b.checking
        ? button(
            w.state === 'approval' ? '查看审批' : w.state === 'question' ? '前往答复' : '打开 Worker',
            () => navigate(c, x.t, x, i),
          )
        : chat(c, x.t);
    appendTo(card, row(link, taskLink(c, x)));
    return card;
  }
  function goalCard(x) {
    const card = cardFor(x, lanes[x.lane], x.lane),
      item = x.item;
    if (x.b)
      appendTo(
        card,
        hint(
          `已交付 ${x.b.workers.filter((w) => workerLane(w) === 'done').length}/${x.b.workers.length} · 批次 ${x.batch}`,
        ),
      );
    if (item) {
      const route = item.workflow || item.route;
      if (route) appendTo(card, paragraph(`工作流 · ${route.title} v${route.version}`));
      if (item.refs?.length) appendTo(card, hint(`已选 ${item.refs.length} 条项目知识`));
    }
    for (const note of x.notes) appendTo(card, hint(note));
    const controls = row(taskLink(c, x));
    if (item && !item.ticket)
      appendTo(
        controls,
        button('定位此目标', () => locateTask(c, x.t, item), ''),
      );
    else if (current(c, x.t)) appendTo(controls, chat(c, x.t));
    appendTo(card, controls);
    return card;
  }
  if (view === 'action') {
    if (!c.priority && !person && !term && !$('goal').value && !$('group').value && !$('topic').value)
      appendTo(root, projectHome(c, { alerts, openThreads, exceptions, overdue, running, pending }));
    const order = ['approval', 'question', 'failed', 'blocked', 'stopped', 'unknown'];
    alerts.sort((a, b) => order.indexOf(a.w.state) - order.indexOf(b.w.state));
    appendTo(
      root,
      hint(
        person
          ? '仅显示本人的分工、交接和发起的逾期或待核对目标。'
          : '按事项计数。逾期提醒仅在本页更新，审批与答复在原生会话处理。',
      ),
    );
    const buckets = priorities(c, alerts, openThreads, exceptions, overdue);
    if (buckets.nav.childElementCount) appendTo(root, buckets.nav);
    for (const a of alerts) if (buckets.show(buckets.key(a))) appendTo(list, workerCard(a));
    if (buckets.show('late')) for (const x of overdue) appendTo(list, goalCard(x));
    if (buckets.show('mail')) mails(openThreads);
    if (buckets.show('review')) for (const x of exceptions) appendTo(list, goalCard(x));
  }
  function mails(threads) {
    for (const { x, m, r } of threads) {
      const card = threadCard(m, r);
      card.dataset.kind = 'mail';
      if (current(c, r) && current(c, m.from))
        appendTo(
          card,
          row(
            button('定位收件箱', () => locateTask(c, r, m, r)),
            taskLink(c, x),
          ),
        );
      else appendTo(card, hint('成员配置已变化，请核对收件箱。', 'warn'));
      appendTo(list, card);
    }
  }
  if (c.pendingOnly && (view === 'messages' || view === 'goals'))
    appendTo(
      root,
      row(
        strongText(view === 'messages' ? '未完成交接' : '尚未派发的待办'),
        button('显示全部' + destinations[view], () => openSection(c, view)),
      ),
    );
  if (view === 'messages') {
    const shown = c.pendingOnly ? openThreads : threads;
    if (shown.length) appendTo(list, transferMap(c, shown));
  }
  if (view === 'facts') appendTo(root, hint('项目已审核知识 · 仅按关键词筛选'));
  directory(c, view, list, rows, term);
  if (view === 'work') {
    appendTo(root, hint('仅列出执行、准备、重连或操作待确认的 Worker。'));
    for (const a of running) appendTo(list, workerCard(a));
  }
  if (view === 'goals') {
    appendTo(root, hint('待办按逾期、优先级、截止时间排序。定位后 2 分钟内打开对应面板。'));
    const shown = c.pendingOnly ? pending : [...pending, ...queue.filter((x) => !pending.includes(x))];
    for (const x of shown) appendTo(list, goalCard(x));
  }
  if (view === 'members') {
    appendTo(root, hint('状态来自已关联的分工，无法确认成员是否在线。'));
    for (const [id, name] of [...people, ['', '未归属 Worker']]) {
      const tasks = workerRows.filter((a) => a.owner === id || (!id && !a.owner));
      if (id ? !memberVisible(id) : !tasks.length || $('person').value) continue;
      const card = article();
      card.dataset.kind = 'member';
      const groups = [...c.teams.values()].filter((g) => g.owner === id || g.members.includes(id));
      const bot = c.bots.find((b) => b.key === id);
      const head = row(identity(bot, name, bot ? bot.ability?.role || '未配置角色' : '独立分工'));
      if (bot) appendTo(head, presence(c, id));
      appendTo(card, head, hint(`当前分工 ${tasks.length}`));
      if (groups.length)
        appendTo(card, hint(groups.map((g) => g.name + (g.owner === id ? '（发起）' : '')).join(' · ')));
      for (const a of tasks) {
        const line = sectionBox('', 'entry');
        appendTo(
          line,
          row(spanText(`#${a.i + 1} ${a.w.role}`), hint(workerLabels[a.w.state] || '待核对')),
          hint(brief(a.x.title)),
          taskLink(c, a.x),
        );
        appendTo(card, line);
      }
      if (id) {
        const unknown = c.scopes.filter((t) => t.key === id && !t.live && t.status !== '暂无批次');
        if (unknown.length) appendTo(card, hint(`${unknown.length} 个对话进度未知`, 'warn'));
        appendTo(
          card,
          row(
            memberLink(c, id),
            button('查看相关目标', () => {
              $('person').value = id;
              c.section = 'goals';
              draw(c);
            }),
          ),
        );
      }
      appendTo(list, card);
    }
  }
  if (!list.childElementCount) appendTo(list, emptyWorkspace(c, view));
  appendTo(root, list);
  return root;
}

function threadCard(m, r) {
  const card = article();
  appendTo(
    card,
    row(strongText(kinds[m.kind]), hint(phase(r), 'pill')),
    hint(`${m.from.name} → ${r.name} · ${clock(m.created)}`),
    paragraph(m.text, 'body'),
  );
  if (r.answer) appendTo(card, hint('答复 · ' + clock(r.replied)), paragraph(r.answer, 'body'));
  return card;
}
