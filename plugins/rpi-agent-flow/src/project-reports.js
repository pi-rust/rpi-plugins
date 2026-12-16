// This panel holds a separate host binding. Resolve saved project references
// against its own connected conversations, never against another panel's state.
let view;
const currentReport = (v) => !!v && v === view && ctx === v.c;
function resetView() {
  view = null;
  $('leadDraft').hidden = true;
  $('leadDraft').replaceChildren();
  $('insights').hidden = true;
  for (const id of ['health', 'reportBody', 'evidence']) $(id).replaceChildren();
  $('reload').disabled = false;
  $('backMail').disabled = false;
}
function reportBusy(v, value) {
  v.busy = value;
  $('insights').setAttribute('aria-busy', String(value));
  $('leadDraft').inert = value;
  const locked = value || !!v.editing;
  $('readReport').disabled = $('reload').disabled = locked;
  $('reportBody').inert = $('reportTabs').inert = $('health').inert = $('evidence').inert = locked;
  $('backMail').disabled = !!v.writing || !!v.editing;
}
async function reportAction(v, task) {
  if (!currentReport(v) || v.busy) return;
  reportBusy(v, true);
  message();
  try {
    await task();
  } catch (e) {
    if (currentReport(v)) message(e.message, true);
  } finally {
    if (currentReport(v)) {
      v.writing = false;
      reportBusy(v, false);
    }
  }
}
$('showReport').onclick = () => {
  const c = ctx;
  if (!c.ready || c.busy || !$('mailCompose').hidden) return;
  const scopes = c.scopes.map((s) => ({
    bot: c.bots.find((b) => b.key === s.key),
    title: s.title,
    name: link(s),
    tools: s.tools,
    key: queue(s),
  }));
  view = { c, scopes, tab: 'activity', metric: 'all', observed: new Map() };
  $('mail').hidden = true;
  $('insights').hidden = false;
  refreshReport(view);
};
$('backMail').onclick = () => {
  if (view?.writing || view?.editing) return;
  resetView();
  $('mail').hidden = false;
  message();
  $('showReport').focus();
};
$('readReport').onclick = () => refreshReport(view);
for (const control of $('reportTabs').children)
  control.onclick = () => {
    const v = view;
    if (!v || v.busy) return;
    v.tab = control.dataset.report;
    message();
    renderTab(v);
  };
function inspectAssignment(x, s, r, c) {
  x.queued = !!x.item && s?.items?.includes(x.item) && !x.item.ticket && !x.replaced;
  const batch = s?.live;
  if (
    !x.item?.batch ||
    batch?.id !== x.item.batch ||
    batch.checking ||
    batch.storage_error ||
    !Array.isArray(batch.workers) ||
    typeof batch.goal !== 'string' ||
    !(batch.goal === x.item.text || batch.goal?.startsWith(x.item.text + '\nBot 职责与已确认的项目约定：'))
  )
    return;
  if (
    batch.workers.length < 1 ||
    batch.workers.length > 8 ||
    batch.workers.some((w) => !textOk(w?.role) || !Number.isInteger(w.attempt) || w.attempt < 1)
  )
    return;
  if (x.replaced) return;
  x.sessions = batch.workers.map((w) => (textOk(w.session) ? w.session : null));
  x.team = projectTeam(c, s, batch);
  const members = x.team ? s.team.members : [];
  x.staff = batch.workers.map((w, i) => ({
    key: members[i],
    role: w.role,
    state: w.state,
    pending: w.pending,
    attempt: w.attempt,
    start: w.start,
    end: w.end,
  }));
  x.stamp = fingerprint(batch.workers.map((w) => [w.session, w.deliveryReport || w.text]));
}
async function collect(v) {
  const c = v.c,
    p = await readProject(c);
  check(c);
  if (!p || !currentReport(v)) return null;
  // projectSnapshot checks its context through the bridge. Translate only the
  // scope list, keeping the original context for project and profile checks.
  if (v.plan !== canonical(p.links)) {
    v.observed.clear();
    v.owner = '';
    v.leadOpen = false;
    v.plan = canonical(p.links);
  }
  const snap = await projectSnapshot(c, p, () => currentReport(v), {
    scopes: v.scopes,
    observed: v.observed,
    inspect: inspectAssignment,
  });
  if (!currentReport(v) || !snap) return null;
  const now = Date.now();
  const rows = snap.rows.map((x, i) => {
    const ref = p.links[i],
      t = v.scopes.find((t) => t.name === ref.source);
    if (x.item?.batch && !v.observed.has(refKey(ref))) v.observed.set(refKey(ref), x.item.batch);
    return {
      ...x,
      n: i + 1,
      ref,
      t,
      owner: t ? brief(t) : '来源已失效',
      approvals: x.staff?.filter((w) => w.state === 'approval').length || 0,
    };
  });
  return { p, rows, events: snap.events, now, mail: snap.mail };
}
function refreshReport(v) {
  reportAction(v, async () => {
    v.data = null;
    v.historyRequest = null;
    v.metric = 'all';
    $('health').replaceChildren(node('small', '正在核对项目…'));
    $('evidence').replaceChildren();
    $('reportBody').replaceChildren();
    try {
      v.data = await collect(v);
    } finally {
      if (currentReport(v)) renderReport(v);
    }
  });
}
const metrics = {
  all: ['任务', () => true],
  complete: ['已交付', (r) => r.phase === 'complete'],
  waiting: ['等前置', (r) => r.wait.length],
  risk: ['需核对', (r) => r.gap || r.phase === 'risk'],
  late: ['已逾期', (r) => r.late],
  approval: ['含待审批', (r) => r.approvals],
};
function totals(rows) {
  return Object.fromEntries(
    Object.entries(metrics).map(([k, [, match]]) => [k, rows.filter(match).length]),
  );
}
function jump(v, index) {
  v.metric = 'all';
  renderEvidence(v);
  const target = $('evidence').children[index + 1];
  target.append(button('返回负责人跟进', () => returnToLead(v, index + 1), 'plain'));
  target.focus();
  target.scrollIntoView({ block: 'center' });
}
function taskJump(v, r) {
  return button(`#${r.n} · ${shortTitle(r.item?.text || r.owner)}`, () => jump(v, r.n - 1), 'jump');
}
function renderReport(v) {
  const box = $('health');
  box.replaceChildren();
  $('evidence').replaceChildren();
  if (!v.data) box.append(node('p', '暂无可用计划。请在 Bot 规划 → 项目总览保存计划或核对来源。'));
  else {
    // Keep the hidden inbox in sync, but never rebase an unsent reply on another ledger.
    if (canonical(v.data.mail) !== canonical(v.c.data) && ![...v.c.drafts.values()].some(Boolean)) {
      v.c.data = v.data.mail;
      render(v.c);
    }
    const { rows, p, now } = v.data,
      gap = rows.find((r) => r.gap)?.gap,
      counts = totals(rows),
      grid = node('div', '', 'metrics'),
      bar = node('progress');
    bar.max = rows.length;
    bar.value = counts.complete;
    bar.setAttribute('aria-label', '交付进度');
    for (const [key, [label]] of Object.entries(metrics)) {
      const b = button('', () => {
        v.metric = key;
        renderEvidence(v);
        $('evidence').scrollIntoView({ block: 'start' });
      });
      b.dataset.count = key;
      b.append(node('strong', String(counts[key])), node('span', label));
      grid.append(b);
    }
    box.append(
      line(
        node('strong', gap ? '项目报告 · 计划待补齐' : `项目报告 · ${Math.floor((100 * counts.complete) / rows.length)}% 已交付`),
        node('small', formatTime(now)),
      ),
      node('h2', p.objective),
      gap ? node('strong', gap, 'error') : bar,
      grid,
      node('small', '按任务计数，分类可重叠。点数字查看依据。缺少关联时无法核实负载及审批。'),
      leadQueue(v),
      projectGraph(p, rows, (i) => jump(v, i)),
    );
    renderEvidence(v);
  }
  renderTab(v);
}
function renderEvidence(v) {
  const box = $('evidence');
  box.replaceChildren(node('h2', '任务依据 · ' + metrics[v.metric][0]));
  for (const b of $('health').querySelectorAll('[data-count]'))
    b.setAttribute('aria-pressed', b.dataset.count === v.metric);
  for (const r of v.data.rows.filter(metrics[v.metric][1])) {
    const card = node('article', '', 'entry');
    card.dataset.phase = r.phase;
    card.tabIndex = -1;
    card.append(
      line(node('strong', `#${r.n} · ${r.owner}`), node('small', r.assignee ? '接管 · ' + r.assignee.name : r.team || '')),
      node('p', r.item?.text || '原任务不可用'),
      node('strong', r.label),
      ...(r.gap ? [node('small', r.gap, 'error')] : []),
    );
    if (r.ref.deps.length)
      card.append(
        node(
          'small',
          '前置 ' + r.ref.deps.map((n) => `#${n} ${r.wait.includes(n) ? '未满足' : '已交付'}`).join(' · '),
        ),
      );
    if (r.objective) card.append(node('small', `阶段 ${r.number} · ${r.objective}`));
    if (r.delivery) card.append(node('small', `接收方 ${r.delivery.owner} · 批次 ${r.delivery.batch}`));
    if (r.item?.batch || r.ref.batch) card.append(node('small', '批次 ' + (r.item?.batch || r.ref.batch)));
    if (timeOk(r.item?.due)) card.append(node('small', '截止 ' + dateLabel(r.item.due)));
    leadActions(v, r, card);
    if (r.t && r.unlinked)
      card.append(
        node('small', '关联需要确认，可能打开或新建来源会话。'),
        button('关联来源对话', () =>
          reportAction(v, async () => {
            await profiles(v.c);
            const plan = await readProject(v.c);
            const source = await projectSource(v.c, r.t);
            check(v.c);
            if (canonical(plan) !== canonical(v.data.p) || !matchLink(source, r.ref))
              throw Error('计划或目标已变化，请刷新报告。');
            if (!currentReport(v)) return;
            await openConversation(
              v.c,
              v.c.scopes.find((s) => link(s) === r.ref.source),
            );
            if (!currentReport(v)) return;
            v.data = null;
            v.metric = 'all';
            try {
              v.data = await collect(v);
            } finally {
              if (currentReport(v)) renderReport(v);
            }
          }),
        ),
      );
    box.append(card);
  }
  if (box.children.length === 1) box.append(node('small', '当前没有匹配的任务。'));
}
function renderTab(v) {
  v.historyRequest = null;
  const box = $('reportBody');
  box.replaceChildren();
  for (const b of $('reportTabs').children) b.setAttribute('aria-pressed', b.dataset.report === v.tab);
  if (v.tab === 'archive') return archiveView(v, box);
  if (!v.data) return;
  ({ activity: timelineView, workload: loadView, week: weeklyView })[v.tab](v, box);
}
const dateLabel = (ms) => `${new Date(ms).getFullYear()} · ${formatTime(ms)}`;
const workerState = (w) => (w.pending ? '待确认' : states[w.state] || '待核对');
function timelineView(v, box) {
  const { rows, events } = v.data;
  const milestones = rows.filter((r) => r.objective);
  if (milestones.length) {
    const phases = node('article');
    phases.append(node('strong', '关联里程碑'));
    for (const r of milestones)
      phases.append(node('small', `${r.team || r.owner} · 阶段 ${r.number} · ${r.label}`), taskJump(v, r));
    box.append(phases);
  }
  box.append(node('strong', '项目事件 · 最近在前'));
  if (!events.length) box.append(node('p', '暂无带时间的项目事件。'));
  for (const e of events) {
    const card = node('div', '', 'event');
    card.append(
      line(
        e.task ? button(e.title, () => jump(v, e.task - 1), 'plain jump') : node('strong', e.title),
        node('small', dateLabel(e.at)),
      ),
      node('p', e.body),
    );
    box.append(card);
  }
  box.append(
    node('strong', '批次内执行时间'),
    node('small', '每批从自己的启动时刻计时。时间不完整时不估算耗时。'),
  );
  for (const r of rows.filter((r) => r.staff)) {
    const card = node('article');
    card.append(taskJump(v, r), node('small', `${r.team || r.owner} · ${r.item.batch}`));
    const valid = (w) =>
      Number.isSafeInteger(w.start) && w.start >= 0 && Number.isSafeInteger(w.end) && w.end >= w.start;
    const span = Math.max(1, ...r.staff.filter(valid).map((w) => w.end));
    for (const w of r.staff) {
      card.append(line(node('strong', w.role), node('small', `第 ${w.attempt} 次 · ${workerState(w)}`)));
      if (!valid(w)) {
        card.append(node('small', '暂无完整区间'));
        continue;
      }
      const track = node('div', '', 'timebar'),
        segment = node('div');
      segment.style.marginLeft = (100 * w.start) / span + '%';
      segment.style.width = (100 * (w.end - w.start)) / span + '%';
      track.append(segment);
      card.append(track, node('small', `+${w.start} → +${w.end} ms · 用时 ${w.end - w.start} ms`));
    }
    box.append(card);
  }
}
function loadView(v, box) {
  box.append(
    node('small', '仅统计计划内已核对的当前团队分工。占用含执行、等待、待审批和待答复，未知不代表空闲。'),
  );
  const people = new Map(),
    unknown = [];
  for (const r of v.data.rows) {
    if (!r.staff) {
      unknown.push(r);
      continue;
    }
    for (const w of r.staff) {
      if (!w.key) {
        if (!unknown.includes(r)) unknown.push(r);
        continue;
      }
      if (!people.has(w.key)) people.set(w.key, []);
      people.get(w.key).push({ w, r });
    }
  }
  for (const jobs of people.values()) {
    const card = node('article'),
      busy = jobs.filter(({ w }) => running(w) || ['approval', 'question'].includes(w.state)).length;
    const unknownCount = jobs.filter(
      ({ w }) => !w.pending && (!Object.hasOwn(states, w.state) || w.state === 'unknown'),
    ).length;
    card.append(line(node('strong', jobs[0].w.role), node('strong', `占用 ${busy} / ${jobs.length}`)));
    if (unknownCount) card.append(node('small', `其中 ${unknownCount} 项状态不明`, 'error'));
    const bar = node('progress');
    bar.max = jobs.length;
    bar.value = busy;
    bar.setAttribute('aria-label', '当前占用分工');
    card.append(bar);
    for (const { r, w } of jobs)
      card.append(line(node('small', r.team, 'assignment'), node('small', workerState(w))), taskJump(v, r));
    box.append(card);
  }
  if (unknown.length) {
    box.append(node('strong', '未归属或无当前分工 · ' + unknown.length));
    for (const r of unknown) box.append(taskJump(v, r));
  }
}
function localDay(ms) {
  const d = new Date(ms);
  return [
    d.getFullYear(),
    String(d.getMonth() + 1).padStart(2, '0'),
    String(d.getDate()).padStart(2, '0'),
  ].join('-');
}
const oneLine = (text) => String(text).replace(/\s+/g, ' ').trim();
function weeklyText({ now, p, events, rows }) {
  const start = new Date(now);
  start.setHours(0, 0, 0, 0);
  start.setDate(start.getDate() - 6);
  const recent = events.filter((e) => e.at >= start.getTime() && e.at <= now);
  const counts = totals(rows),
    lines = [
      `项目周报 · ${localDay(start)} 至 ${localDay(now)}`,
      oneLine(p.objective),
      '',
      `截至 ${dateLabel(now)} · 已交付 ${counts.complete}/${counts.all} · 等前置 ${counts.waiting} · 需核对 ${counts.risk} · 逾期 ${counts.late} · 含待审批 ${counts.approval}`,
      ...rows.filter((r) => r.gap).map((r) => `#${r.n} · ${r.gap}`),
      '当前任务快照（交付时间未必在本周）',
    ];
  for (const r of rows)
    lines.push(
      `- #${r.n} ${oneLine(r.item?.text || '记录失效')} · ${oneLine(r.team || r.owner)} · ${oneLine(r.label)}${r.item?.batch ? ' · ' + r.item.batch : ''}`,
    );
  lines.push('', '近七个自然日的已记录事件');
  for (const e of [...recent].reverse())
    lines.push(`- ${dateLabel(e.at)} ${oneLine(e.title)} · ${oneLine(e.body)}`);
  if (!recent.length) lines.push('暂无带日期的项目事件。');
  lines.push('', '下一步');
  for (const r of rows.filter((r) => r.phase !== 'complete')) {
    const todo = r.wait.length
      ? '先核对 ' + r.wait.map((n) => '#' + n).join('、')
      : r.phase === 'risk'
        ? '人工核对来源和回执'
        : r.phase === 'ready'
          ? '确认分工后派发'
          : '跟进当前交付';
    lines.push(`- #${r.n} ${todo}`);
  }
  if (counts.complete === counts.all) lines.push('请核对验收结果，再决定是否归档。');
  return lines.join('\n');
}
function selectable(title, text) {
  const area = node('textarea', '', 'sheet');
  area.readOnly = true;
  area.value = text;
  area.setAttribute('aria-label', title);
  const select = button('全选文本', () => {
    area.focus();
    area.select();
    area.scrollTop = 0;
  });
  return [
    line(node('strong', title), select),
    area,
    node('small', '全选后按 ⌘C 或 Ctrl+C 复制。分享前请检查敏感内容。'),
  ];
}
function weeklyView(v, box) {
  box.append(
    ...selectable('项目周报', weeklyText(v.data)),
    node('small', '按本地日期统计，含今天。基于当前关联计划可读的记录，缺少来源的任务请手动核对。'),
  );
}
const archiveKey = (c) => c.project.replace('bots.v1', 'project-reports.v1');
function archiveSummary(data) {
  const rows = data.rows.map((r) => ({
    title: shortTitle(oneLine(r.item.text)),
    batch: r.delivery?.batch || r.item.batch,
    team: shortTitle(oneLine(r.delivery?.owner || r.team || r.owner)),
    deps: r.ref.deps,
  }));
  return { objective: data.p.objective, rows };
}
function archiveText(item) {
  return [
    `项目交付摘要 · ${dateLabel(item.at)}`,
    oneLine(item.objective),
    `已交付 ${item.rows.length}/${item.rows.length}，请另行核对最终验收。`,
    ...item.rows.map(
      (r, i) =>
        `#${i + 1} ${oneLine(r.title)} · ${oneLine(r.team)} · ${r.batch}${r.deps.length ? ' · 前置 ' + r.deps.join('、') : ''}`,
    ),
  ].join('\n');
}
function archiveStamp({ p, rows }) {
  return fingerprint(
    canonical([
      p,
      rows.map((r) => [
        r.ref,
        r.item,
        r.phase,
        r.team,
        r.owner,
        r.staff,
        r.stamp,
        r.history?.updated,
        ...(r.delivery ? [r.delivery] : []),
        r.label,
      ]),
    ]),
  );
}
async function archives(c) {
  const saved = await get(c, archiveKey(c), null);
  if (saved === null) return null;
  if (
    saved?.project !== c.project ||
    !Array.isArray(saved.items) ||
    saved.items.length > 10 ||
    !saved.items.every(
      (item) =>
        idOk(item?.id) &&
        timeOk(item.at) &&
        textOk(item.objective) &&
        typeof item.rev === 'string' &&
        /^[a-f0-9]{16}$/.test(item.rev) &&
        Array.isArray(item.rows) &&
        item.rows.length > 0 &&
        item.rows.length <= 12 &&
        item.rows.every(
          (r, i) =>
            textOk(r?.title) &&
            batchOk(r.batch) &&
            textOk(r.team) &&
            Array.isArray(r.deps) &&
            r.deps.every((n) => Number.isInteger(n) && n >= 1 && n <= i) &&
            new Set(r.deps).size === r.deps.length,
        ),
    ) ||
    new Set(saved.items.map((x) => x.id)).size !== saved.items.length
  )
    throw Error('归档数据异常，已停止写入。');
  return saved;
}
function historyView(v, box, before) {
  const { c, data } = v,
    items = before?.items || [];
  box.replaceChildren(
    node('strong', `交付归档 · ${items.length}/10`),
    node(
      'small',
      '仅保存目标、任务短标题、批次、团队或来源、依赖和归档时间。原计划不变。最多 10 份，共 15 KiB。',
    ),
  );
  if (data?.rows.some((r) => r.gap)) box.append(node('small', '请先关联后续阶段，再核对归档。'));
  else if (data && data.rows.every((r) => r.phase === 'complete' && (r.delivery || r.item?.batch))) {
    const rev = archiveStamp(data),
      next = { ...archiveSummary(data), rev, at: Date.now(), id: randomId() };
    if (items.some((item) => item.rev === rev)) box.append(node('small', '本次交付已归档。'));
    else {
      const preview = detail('核对归档内容', archiveText(next));
      preview.open = true;
      const save = button(
        '确认归档',
        () =>
          reportAction(v, async () => {
            const fresh = await collect(v);
            if (!currentReport(v)) return;
            if (!fresh || archiveStamp(fresh) !== rev || !fresh.rows.every((r) => !r.gap && r.phase === 'complete'))
              throw Error('交付已变化，请刷新报告后重新核对。');
            if (items.length >= 10) throw Error('归档已满，请先整理旧摘要。');
            const after = { project: c.project, items: [{ ...next, at: Date.now() }, ...items] };
            await writeArchive(v, before, after, box);
          }),
        'primary',
      );
      box.append(preview, save);
    }
  } else box.append(node('small', '仅在关联任务全部交付且回执可核对时才可归档。'));
  for (const item of items) {
    const card = node('details');
    card.append(
      node('summary', `${dateLabel(item.at)} · ${shortTitle(item.objective)}`),
      ...selectable('历史交付摘要', archiveText(item)),
    );
    const remove = button('移除此摘要', () => {
      if (remove.textContent !== '确认移除此摘要') {
        remove.textContent = '确认移除此摘要';
        return;
      }
      reportAction(v, () =>
        writeArchive(v, before, { project: c.project, items: items.filter((x) => x.id !== item.id) }, box),
      );
    });
    card.append(remove);
    box.append(card);
  }
}
async function writeArchive(v, before, after, box) {
  const c = v.c;
  if (!currentReport(v)) return;
  if (bytes(JSON.stringify(after)) > 15360) throw Error('归档空间不足，请先整理旧摘要。');
  v.writing = true;
  $('backMail').disabled = true;
  await commit(c, archiveKey(c), before, after, null);
  check(c);
  if (!currentReport(v)) return;
  historyView(v, box, after);
  message('归档已更新，原计划未修改。');
}
async function archiveView(v, box) {
  const token = (v.historyRequest = {});
  box.append(node('small', '正在读取历史…'));
  try {
    const before = await archives(v.c);
    if (currentReport(v) && v.tab === 'archive' && v.historyRequest === token) historyView(v, box, before);
  } catch (e) {
    if (currentReport(v) && v.tab === 'archive' && v.historyRequest === token)
      box.replaceChildren(node('p', e.message, 'error'));
  }
}
