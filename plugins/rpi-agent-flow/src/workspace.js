// Keep navigation local to this panel. Resolve stable identifiers against the
// latest project snapshot each time, never retain an old Worker or session.
function taskRef(x) {
  const id = x.item?.id || (x.batch && 'batch-' + x.batch) || x.threads?.[0]?.r.id || [...x.goals][0];
  return { type: 'task', key: targetId(x.t, id) };
}
function detailLink(c, ref, text) {
  const b = button(
    text,
    () => {
      if (ctx !== c || !c.ready) return;
      // A new pick in the split list starts its own route. Only links within
      // the detail pane should extend the drill-down stack.
      if (!$('detailPane').contains(b)) c.path.length = 0;
      const original = c.path.length === 0;
      if (original) c.returnControl = b;
      const pos = c.path.findIndex((v) => v.type === ref.type && v.key === ref.key);
      if (pos >= 0) c.path.length = pos;
      if (original) c.returnY = window.scrollY;
      else if (pos < 0) {
        c.path.at(-1).scroll = [$('detailPane').scrollTop, window.scrollY];
      }
      if (c.path.length >= 8) c.path.shift();
      c.path.push(ref);
      renderDetail(c, true);
    },
    'detail-link',
  );
  b.dataset.open = ref.type;
  b.dataset.identity = ref.key;
  b.setAttribute('aria-controls', 'detailPane');
  return b;
}
function memberLink(c, key, text = '成员详情') {
  return detailLink(c, { type: 'member', key }, text);
}
function taskLink(c, x, text = '任务详情') {
  return detailLink(c, taskRef(x), text);
}
function closeDetail(c, all) {
  if (!c.path.length) return;
  if (all) c.path.length = 0;
  else c.path.pop();
  renderDetail(c, true);
  if (c.path.length) {
    const [panelY, windowY] = c.path.at(-1).scroll || [0, 0];
    $('detailPane').scrollTop = panelY;
    window.scrollTo(0, windowY);
  } else {
    window.scrollTo(0, c.returnY || 0);
    const target = c.returnControl?.offsetWidth
      ? c.returnControl
      : $('views').querySelector('[aria-pressed=true]');
    (target?.offsetWidth ? target : $('toggleNav')).focus({ preventScroll: true });
    c.returnControl = null;
  }
}
function renderDetail(c, focus = false, rebuild = true) {
  const pane = $('detailPane'),
    ref = c.path.at(-1);
  pane.hidden = !ref;
  for (const link of $('workspace').querySelectorAll('#overview [data-open],#roster [data-open]')) {
    if (ref && link.dataset.open === ref.type && link.dataset.identity === ref.key)
      link.setAttribute('aria-current', 'true');
    else link.removeAttribute('aria-current');
  }
  $('board').classList.toggle('viewing', !!ref);
  if (!ref) {
    c.memberFacts = null;
    pane.replaceChildren();
    return;
  }
  // Search and filter changes only replace the list. Keep the reader's
  // report, chart, focus and scroll until the source snapshot changes.
  if (!rebuild) return;
  c.memberFacts = null;
  const previous = pane.querySelectorAll('details[open]');
  const expanded = focus ? null : new Set([...previous].map((el) => el.dataset.fold));
  const heading = strongText(ref.type === 'task' ? '任务详情' : '成员详情');
  heading.tabIndex = -1;
  const back = button(c.path.length > 1 ? '‹ 返回上一级' : '‹ 返回列表', () => closeDetail(c, false));
  back.id = 'returnDetail';
  const nav = row(back, heading);
  nav.classList.add('detail-nav');
  if (c.path.length > 1)
    appendTo(
      nav,
      button('回到列表', () => closeDetail(c, true)),
    );
  const content = sectionBox('', 'detail-body');
  pane.replaceChildren(nav, content);
  if (ref.type === 'task') {
    const matches = c.tasks.filter((x) => taskRef(x).key === ref.key);
    if (matches.length === 1) taskPage(c, content, matches[0]);
  } else {
    const b = c.bots.find((b) => b.key === ref.key);
    if (b) memberPage(c, content, b);
  }
  if (!content.childElementCount)
    appendTo(content, paragraph('原记录已变化或不可用，请返回列表重新选择。', 'warn'));
  if (expanded)
    for (const el of pane.querySelectorAll('details[data-fold]')) el.open = expanded.has(el.dataset.fold);
  if (focus) {
    pane.scrollTop = 0;
    heading.focus({ preventScroll: true });
    if (!matchMedia('(min-width: 860px)').matches) window.scrollTo(0, 0);
    else if (pane.getBoundingClientRect().top > window.innerHeight / 2)
      pane.scrollIntoView({ block: 'start' });
  }
}
function taskPage(c, root, x) {
  const item = x.item,
    src = current(c, x.t),
    group = c.teams.get(x.team),
    route = item?.workflow || item?.route;
  const hero = article('', 'hero');
  appendTo(hero, row(hint(caption(x.t)), spanText(lanes[x.lane], 'pill')), titleText(x.title));
  badge(hero, x);
  if (x.batch) appendTo(hero, hint('批次 ' + x.batch));
  if (route) appendTo(hero, hint(`工作流 · ${route.title} v${route.version}`));
  if (item?.refs?.length) appendTo(hero, hint(`关联知识 ${item.refs.length} 条 · 派发前核对有效版本`));
  if (group) appendTo(hero, hint('团队 · ' + group.name));
  for (const note of x.notes) appendTo(hero, hint(note));
  const actions = row();
  if (src) appendTo(actions, memberLink(c, src.key, '来源成员'), chat(c, src));
  if (item && !item.ticket)
    appendTo(
      actions,
      button(
        item.batch &&
          x.b &&
          x.b.workers.every((w) => workerLane(w) === 'done') &&
          ['done', 'review'].includes(x.lane)
          ? '定位复盘'
          : '定位此目标',
        () => locateTask(c, x.t, item),
        'primary',
      ),
    );
  if (item && src && editable(c, src, item))
    appendTo(
      actions,
      button('编辑待办', () => compose(c, link(src), item)),
    );
  if (actions.childElementCount) appendTo(hero, actions);
  const urgent = ['approval', 'question', 'failed', 'stopped']
    .map((state) => x.b?.workers.findIndex((w) => w.state === state && w.session && !w.pending))
    .find((i) => i >= 0);
  if (urgent >= 0 && !x.b.checking) {
    const w = x.b.workers[urgent];
    appendTo(
      hero,
      button(
        `${w.state === 'approval' ? '查看审批' : w.state === 'question' ? '前往答复' : '核对异常'} · #${urgent + 1} ${w.role}`,
        () => navigate(c, x.t, x, urgent),
        '',
      ),
    );
  }
  if (c.view === 'center')
    appendTo(
      hero,
      button('在看板查看', () => {
        c.back = Object.fromEntries(
          ['person', 'group', 'topic', 'goal', 'query'].map((id) => [id, $(id).value]),
        );
        closeDetail(c, true);
        clearFilters();
        $('goal').value = [...x.goals][0] || '';
        c.view = 'tasks';
        draw(c);
        window.scrollTo(0, 0);
      }),
    );
  appendTo(root, hero);
  projectNeighbors(c, root, x);
  if (x.b) {
    const workers = x.b.workers,
      bar = progress(workers),
      done = bar.value;
    appendTo(
      root,
      row(titleText('分工与依赖'), hint(`已交付 ${done}/${workers.length}`)),
      bar,
      taskVisuals(c, x, root),
    );
    const box = workerDetails(c, x);
    for (const [i, part] of [...box.querySelectorAll('.entry')].entries()) {
      part.dataset.workerStep = i;
      part.tabIndex = -1;
      const owner = group?.members[i],
        w = workers[i];
      const line = row(hint(`第 ${w.attempt || 1} 次 · ${owner ? '团队分工' : '未归属 Worker'}`));
      if (owner) appendTo(line, memberLink(c, owner));
      appendTo(part, line);
      if (w.state === 'done' && !w.pending && !x.b.checking && !x.b.storage_error)
        appendTo(part, reportLink(c, x, w, i));
      appendTo(root, part);
    }
  } else if (item && !item.batch && !item.ticket)
    appendTo(root, paragraph('可先定位目标，再到项目知识选取条目，或在 Bot 工作流核对计划。'));
  const linked = c.tasks.flatMap((other) =>
    (other.threads || []).filter(
      ({ m }) =>
        other === x ||
        (item && m.goal === item.id && link(m.from) === link(x.t) && (!m.batch || m.batch === x.batch)),
    ),
  );
  if (linked.length) {
    appendTo(root, titleText('关联交接'));
    for (const { m, r } of linked) {
      const card = threadCard(m, r);
      transferLinks(c, card, m, r, x);
      if (current(c, m.from) && current(c, r))
        appendTo(card, row(memberLink(c, m.from.key, '发起人'), memberLink(c, r.key, '接收人')));
      if (!r.done && current(c, r) && current(c, m.from))
        appendTo(
          card,
          button('定位收件箱', () => locateTask(c, r, m, r)),
        );
      appendTo(root, card);
    }
  }
  if (c.events.some((e) => e.x === x) || x.b) {
    const history = block('任务时间线');
    history.dataset.fold = 'detail:' + taskRef(x).key;
    appendTo(
      history,
      timeline(c, (other) => other === x),
    );
    appendTo(root, history);
  }
}
function memberPage(c, root, b) {
  const scopes = c.scopes.filter((t) => t.key === b.key),
    groups = [...c.teams.values()].filter((g) => g.owner === b.key || g.members.includes(b.key));
  const hero = article('', 'hero');
  appendTo(
    hero,
    row(identity(b, b.name, b.ability?.role || '未配置角色'), presence(c, b.key)),
    button(
      '分配任务',
      () => compose(c, link(scopes.find((t) => link(t) === $('topic').value) || scopes[0])),
      'primary',
    ),
    hint('工具上限 · ' + permissions[b.tools || 'read']),
  );
  if (typeof b.purpose === 'string' && b.purpose.trim()) appendTo(hero, paragraph(b.purpose, 'body'));
  if (Array.isArray(b.ability?.tags) && b.ability.tags.length)
    appendTo(hero, hint(b.ability.tags.join(' · ')));
  if (groups.length)
    appendTo(
      hero,
      hint('团队 · ' + groups.map((g) => g.name + (g.owner === b.key ? '（发起）' : '')).join('、')),
    );
  appendTo(root, hero);
  const assigned = [],
    owned = [],
    mail = [];
  for (const x of c.tasks) {
    const i = c.teams.get(x.team)?.members.indexOf(b.key) ?? -1;
    if (i >= 0 && x.b?.workers[i]) {
      const w = x.b.workers[i];
      assigned.push(
        row(taskLink(c, x, brief(x.title)), hint(`#${i + 1} · ${workerLabels[w.state] || '状态未知'}`)),
      );
    }
    if (x.t.key === b.key && !x.mail) owned.push(row(taskLink(c, x, brief(x.title)), hint(lanes[x.lane])));
    for (const { m, r } of x.threads || [])
      if (!r.done && (r.key === b.key || m.from.key === b.key))
        mail.push(
          row(taskLink(c, x, brief(m.text)), hint(`${r.key === b.key ? '收到' : '发出'} · ${phase(r)}`)),
        );
  }
  appendTo(root, hint('显示该成员在当前项目的全部记录，不受列表筛选限制。'));
  for (const [name, entries] of [
    ['当前分工', assigned],
    ['发起目标', owned],
    ['未完成交接', mail],
  ]) {
    const section = sectionBox('', 'entry');
    appendTo(section, row(titleText(name), hint(String(entries.length))));
    if (entries.length) appendTo(section, ...entries);
    else appendTo(section, hint('暂无已核实记录'));
    appendTo(root, section);
  }
  memberRecords(c, root, b, scopes);
  appendTo(root, titleText('来源对话'));
  for (const t of scopes) {
    const card = article();
    appendTo(card, row(strongText(t.title), chat(c, t)), hint([t.status, ...t.errors].join(' · ')));
    if (t.long && !t.long.closed)
      appendTo(card, paragraph(`第 ${t.long.steps.length} 阶段 · ${t.long.objective}`, 'body'));
    appendTo(root, card);
  }
}
function emptyWorkspace(c, view) {
  const box = node('div', '', 'empty-workspace');
  const filtered = ['person', 'group', 'topic', 'goal', 'query'].some((id) => $(id).value);
  const uncertain =
    c.error || c.scopes.some((t) => t.errors.length || (!t.live && t.status !== '暂无批次'));
  if (!c.scopes.length) {
    appendTo(
      box,
      titleText('建立你的项目团队'),
      paragraph('请先在 Bots 创建成员，或从项目菜单选择「新建 Bot」。首次组队可打开 Bot 工作流 → 编排 → 项目启动向导。'),
    );
  } else if (filtered) {
    appendTo(
      box,
      titleText('没有匹配的记录'),
      button('清除筛选', () => {
        clearFilters();
        draw(c);
      }),
    );
  } else if (uncertain) {
    appendTo(
      box,
      titleText('暂无可显示的记录'),
      paragraph('部分数据不可用，请核对关联状态。'),
      button('查看对话', () => {
        drawScopes(c);
        $('connections').open = true;
        $('connections').scrollIntoView({ block: 'nearest' });
      }),
    );
  } else {
    appendTo(
      box,
      titleText(
        '暂无' +
          ({ action: '待处理事项', work: '执行中的任务', facts: '已审核知识' }[view] || destinations[view]),
      ),
    );
    if (view !== 'goals')
      appendTo(
        box,
        button('查看目标', () => {
          c.section = 'goals';
          draw(c);
        }),
      );
  }
  return box;
}
