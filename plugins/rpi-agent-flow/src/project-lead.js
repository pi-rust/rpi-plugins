// Responsibility follows the linked conversation. A worker's role alone cannot identify a Bot.
function linkedThreads(data, r) {
  const list = [];
  if (!r.item || r.replaced) return list;
  for (const m of data.mail?.items || []) {
    const sent =
      link(m.from) === r.ref.source && m.goal === r.item.id && (!m.batch || m.batch === r.item.batch);
    for (const recipient of m.to) {
      if (
        sent ||
        (link(recipient) === r.ref.source && recipient.id === r.item.id && m.text === r.item.text)
      )
        list.push({ m, recipient });
    }
  }
  return list;
}
function leadQueue(v) {
  const { rows } = v.data,
    box = node('details', '', 'leadQueue'),
    filter = node('select'),
    list = node('section');
  box.open = !!v.leadOpen;
  box.ontoggle = () => {
    if (box.isConnected) v.leadOpen = box.open;
  };
  const owners = new Map(),
    impact = rows.map(() => new Set());
  for (const r of [...rows].reverse()) {
    for (const n of r.wait) {
      impact[n - 1].add(r.n);
      for (const child of impact[r.n - 1]) impact[n - 1].add(child);
    }
  }
  const actions = rows
    .map((r) => {
      const threads = linkedThreads(v.data, r).filter((x) => !x.recipient.done);
      const pending = threads.some((x) => x.recipient.intent || x.recipient.answer);
      const urgent = r.approvals || r.staff?.some((w) => w.state === 'question');
      const priority = urgent
        ? 0
        : pending
          ? 1
          : r.gap || (r.phase === 'risk' && !r.wait.length)
            ? 2
            : impact[r.n - 1].size
              ? 3
              : threads.length
                ? 4
                : 5;
      return { r, threads, priority, impact: impact[r.n - 1].size };
    })
    .filter(({ r, threads }) => r.gap || r.phase !== 'complete' || threads.length)
    .sort((a, b) => a.priority - b.priority || b.impact - a.impact || a.r.n - b.r.n);
  const ownerKey = (r) => r.assignee?.key || r.t?.bot.key || 'missing';
  const ownerName = (r) => r.assignee?.name || r.t?.bot.name || '来源已失效';
  for (const { r } of actions) owners.set(ownerKey(r), ownerName(r));
  box.append(node('summary', `负责人跟进 · ${actions.length} 项`));
  if (!actions.length) {
    box.append(node('small', '当前没有未交付任务或待跟进的交接。'));
    return box;
  }
  filter.setAttribute('aria-label', '按负责人筛选');
  filter.append(new Option('全部负责人', ''), ...[...owners].map(([k, name]) => new Option(name, k)));
  filter.value = owners.has(v.owner) ? v.owner : '';
  function draw() {
    v.owner = filter.value;
    list.replaceChildren();
    for (const { r, threads, impact } of actions) {
      if (v.owner && ownerKey(r) !== v.owner) continue;
      const card = node('div', '', 'leadRow');
      card.append(
        line(node('strong', ownerName(r)), node('small', impact ? `影响 ${impact} 项` : r.team || '')),
        taskJump(v, r),
        node('small', r.gap || r.label, r.gap || r.phase === 'risk' ? 'error' : ''),
      );
      if (threads.length)
        card.append(
          node(
            'small',
            `未结束交接 ${threads.length} · 已答复 ${threads.filter((x) => x.recipient.answer).length}`,
          ),
        );
      card.dataset.number = r.n;
      list.append(card);
    }
  }
  filter.onchange = draw;
  draw();
  box.append(
    filter,
    node('small', '按当前负责人筛选。转派后显示接管成员。影响数为等待该项的下游任务总数。'),
    list,
  );
  return box;
}
function returnToLead(v, number) {
  const list = $('health').querySelector('.leadQueue');
  list.open = true;
  const target = list.querySelector(`[data-number="${number}"] button`) || list.querySelector('summary');
  target.focus();
  target.scrollIntoView({ block: 'center' });
}
function leadActions(v, r, card) {
  if (r.wait.length) {
    const row = node('div', '', 'row');
    for (const n of r.wait) row.append(button(`查看前置 #${n}`, () => jump(v, n - 1), 'plain'));
    card.append(row);
  }
  for (const [i, w] of (r.staff || []).entries()) {
    const row = line(node('small', `${w.role} · 第 ${w.attempt} 次 · ${workerState(w)}`));
    if (r.sessions[i] && !w.pending && w.state !== 'done' && !r.item.ticket) {
      const title =
        w.state === 'approval' ? '前往审批' : w.state === 'question' ? '前往答复' : '打开 Worker';
      row.append(button(title, () => reportAction(v, () => openAssignment(v, r, i)), 'plain'));
    }
    card.append(row);
  }
  if (r.queued && !r.history) {
    const row = node('div', '', 'row');
    row.append(
      button(
        '打开来源对话',
        () =>
          reportAction(v, async () => {
            await recheckLead(v, r);
            if (currentReport(v)) await openConversation(v.c, sourceScope(v, r));
          }),
        'plain',
      ),
    );
    if (!r.item.move && v.c.bots.length > 1 && (!r.item.batch || r.staff)) {
      row.append(button('起草协作', () => editHandoff(v, r), 'primary'));
      if (!r.item.batch && !r.item.starter && !r.item.take && !r.step)
        row.append(button('起草转派', () => reportAction(v, async () => {
          await recheckLead(v, r);
          if (!currentReport(v)) return;
          await verify(v.c);
          if (!currentReport(v)) return;
          resetView();
          $('mail').hidden = false;
          await compose(v.c, true, { source: r.ref.source }, r.item.id);
          $('kind').value = 'transfer';
          $('kind').onchange();
        })));
    }
    card.append(row);
  }
  const threads = linkedThreads(v.data, r);
  if (!threads.length) return;
  const section = node('details', '', 'leadThreads');
  section.append(node('summary', `协作进度 · ${threads.length} 人次`));
  for (const { m, recipient: t } of threads) {
    const at = t.done || t.replied || t.accepted || m.created;
    const item = node('div', '', 'leadRow');
    item.append(
      node('strong', `${m.from.name} → ${t.name} · ${kinds[m.kind]}`),
      node('small', `${dateLabel(at)} · ${phase(t)}`),
    );
    if (t.answer) item.append(node('p', t.answer));
    if (current(v.c, m.from) && current(v.c, t))
      item.append(
        button(t.done ? '查看记录' : t.answer ? '核对答复' : '处理交接', () =>
          reportAction(v, () => openThread(v, r, m, t)),
        ),
      );
    section.append(item);
  }
  card.append(section);
}
const sourceScope = (v, r) => v.c.scopes.find((t) => link(t) === r.ref.source);
async function recheckLead(v, r) {
  message('正在核对项目和分工…');
  const latest = await collect(v);
  if (
    !currentReport(v) ||
    !latest ||
    canonical(latest.p) !== canonical(v.data.p) ||
    canonical(latest.rows[r.n - 1]) !== canonical(r)
  )
    throw Error('项目、任务或分工已变化，请刷新报告。');
  message();
  return latest;
}
async function openAssignment(v, r, i) {
  await recheckLead(v, r);
  if (!currentReport(v)) return;
  const source = r.ref.source,
    id = r.item.batch,
    b = await call('flow-state', { source }),
    w = b?.workers?.[i],
    before = r.staff[i];
  if (!currentReport(v)) return;
  if (
    b?.id !== id ||
    b.checking ||
    b.storage_error ||
    !w ||
    w.pending ||
    w.session !== r.sessions[i] ||
    w.role !== before.role ||
    w.attempt !== before.attempt ||
    w.state !== before.state ||
    !(b.goal === r.item.text || b.goal?.startsWith(r.item.text + '\nBot 职责与已确认的项目约定：'))
  )
    throw Error('Worker 已变化，请刷新报告。');
  const result = await call('flow-open', { source, id, index: i });
  if (!currentReport(v)) return;
  if (!result?.opened) throw Error('未确认打开 Worker。');
  message('已打开 Worker。请在原生会话处理审批或答复。');
}
async function openThread(v, r, m, t) {
  const latest = await recheckLead(v, r),
    c = v.c;
  if (!currentReport(v)) return;
  if (!latest.mail?.items.some((x) => canonical(x) === canonical(m)))
    throw Error('交接已变化，请刷新报告。');
  await verify(c);
  if (!currentReport(v)) return;
  if (canonical(latest.mail) !== canonical(c.data)) throw Error('收件箱已变化，请返回并重新读取。');
  resetView();
  $('mail').hidden = false;
  $('mailBot').value = t.answer ? m.from.key : t.key;
  switchBox(c, t.answer ? 'out' : 'in');
  const target = $('mailList').querySelector(`[data-recipient="${t.id}"]`);
  target.tabIndex = -1;
  target.focus();
  target.scrollIntoView({ block: 'center' });
  message('已定位协作记录，请核对成员和回执。');
}
// The draft stays in this panel. Only the explicit submit writes to the project inbox.
function editHandoff(v, r) {
  if (!currentReport(v) || v.editing || v.busy) return;
  const c = v.c,
    from = sourceScope(v, r),
    box = $('leadDraft'),
    kind = node('select'),
    to = node('select'),
    text = node('textarea'),
    hint = node('small');
  const candidates = c.scopes.filter((t) => t.key !== from.key);
  const routes = v.data.rows.filter(
    (x) =>
      x.t &&
      x.t.bot.key !== from.key &&
      x.item &&
      !x.item.ticket &&
      !x.replaced &&
      (r.wait.includes(x.n) || (r.phase === 'complete' && x.ref.deps.includes(r.n) && x.phase === 'ready')),
  );
  const upstream = routes.find((x) => r.wait.includes(x.n)),
    pick = upstream || routes[0];
  const name = (t) => {
    const related = routes.filter((x) => x.ref.source === link(t));
    return (related.length ? related.map((x) => '#' + x.n).join('、') + ' · ' : '') + label(t);
  };
  to.append(...candidates.map((t) => new Option(name(t), link(t))));
  if (pick) to.value = pick.ref.source;
  kind.append(
    ...Object.entries(kinds)
      .filter(([key]) => key !== 'transfer' && (key !== 'handoff' || r.phase === 'complete'))
      .map(([k, n]) => new Option(n, k)),
  );
  kind.value = upstream ? 'help' : pick ? 'handoff' : r.phase === 'complete' ? 'review' : 'help';
  text.rows = 5;
  text.value =
    `${r.phase === 'complete' ? '已交付' : '请协助核对'} #${r.n} ${shortTitle(oneLine(r.item.text))}。` +
    (upstream
      ? '请反馈前置交付进度、阻塞原因和下一步。'
      : pick
        ? '请核对交付后继续原有下游任务，避免重复入队。'
        : '请反馈核对结果和下一步。');
  function field(title, control) {
    const label = node('label', title);
    label.append(control);
    return label;
  }
  function explain() {
    const target = routes.filter((x) => x.ref.source === to.value);
    hint.textContent = target.length
      ? target.map((x) => `#${x.n} ${x.team || x.owner} · ${x.label}`).join(' / ')
      : '请核对接收成员、专题和工具权限。';
  }
  to.onchange = explain;
  explain();
  function close() {
    v.editing = false;
    box.hidden = true;
    box.replaceChildren();
    reportBusy(v, false);
    message();
    jump(v, r.n - 1);
  }
  const send = button(
    '发送到项目收件箱',
    () =>
      reportAction(v, async () => {
        const recipient = candidates.find((t) => link(t) === to.value),
          content = text.value.trim();
        if (!recipient || !textOk(content)) throw Error('请核对接收对话并填写 1–900 字节的交接说明。');
        const fresh = await recheckLead(v, r);
        if (!currentReport(v)) return;
        if (
          routes.some((x) => x.ref.source === to.value && canonical(x) !== canonical(fresh.rows[x.n - 1]))
        )
          throw Error('关联任务已变化，请取消并刷新报告。');
        if (canonical(fresh.mail) !== canonical(v.data.mail))
          throw Error('协作记录已变化，请保留草稿并重新读取。');
        await verify(c);
        if (!currentReport(v)) return;
        if (canonical(c.data) !== canonical(fresh.mail))
          throw Error('收件箱已变化，请保留草稿并重新读取。');
        const queue = await readQueue(c, from);
        if (!queue?.items.some((x) => canonical(x) === canonical(r.item)))
          throw Error('来源目标已变化，请刷新报告。');
        v.writing = true;
        const m = await postMail(c, from, r.item.id, r.item.batch, kind.value, content, [recipient]);
        await alertLocal(c, `${kinds[m.kind]} · 1 位接收人`);
        check(c);
        v.editing = false;
        box.hidden = true;
        box.replaceChildren();
        $('mailBot').value = from.key;
        switchBox(c, 'out');
        resetView();
        $('mail').hidden = false;
      }),
    'primary',
  );
  box.replaceChildren(
    node('strong', `协作草稿 · #${r.n} ${r.team || r.owner}`),
    node('small', '发起对话 · ' + label(from)),
    field('接收对话', to),
    hint,
    field('协作类型', kind),
    field('交接说明', text),
    node('small', '仅发送上面的文字和来源编号。接收人自行决定是否入队，已有任务可直接答复。'),
    line(button('取消草稿', close), send),
  );
  v.editing = true;
  reportBusy(v, false);
  box.hidden = false;
  message();
  to.focus();
  box.scrollIntoView({ block: 'start' });
}
