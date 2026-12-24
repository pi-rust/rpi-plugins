function drawScopes(c) {
  const person = $('person').value,
    topic = $('topic').value;
  $('scopes').replaceChildren(
    ...c.scopes
      .filter((s) => (!person || person === s.key) && (!topic || topic === link(s)))
      .map((t) => {
        const card = article();
        appendTo(
          card,
          row(strongText(caption(t)), chat(c, t)),
          hint([permissions[t.tools], t.status, ...t.errors].join(' · ')),
        );
        return card;
      }),
  );
}
$('coverage').onclick = () => {
  if (ctx?.ready && !$('connections').open) drawScopes(ctx);
};
function draw(c, fresh = false) {
  if (c !== ctx || !c.ready) return;
  const person = $('person').value,
    group = $('group').value,
    topic = $('topic').value,
    goal = $('goal').value,
    term = $('query').value.trim().toLowerCase();
  function visible(x, more = '') {
    if (
      (person && !x.people.has(person)) ||
      (group && x.team !== group && x.originTeam !== group) ||
      (topic && !x.topics.has(topic)) ||
      (goal && !x.goals.has(goal))
    )
      return false;
    if (!term) return true;
    return [
      x.title,
      x.batch,
      caption(x.t),
      more,
      x.schedule,
      c.view === 'center' && c.section === 'teams' ? c.teams.get(x.team)?.caption : '',
      ...(x.notes || []),
      ...(x.b?.workers || []).map((w) => w.role),
      ...(c.view === 'center' && c.section === 'messages'
        ? (x.threads || []).map(({ r }) => r.answer)
        : []),
      ...(c.view === 'center' ? [...x.people].map((id) => c.bots.find((b) => b.key === id)?.name) : []),
    ]
      .join(' ')
      .toLowerCase()
      .includes(term);
  }
  const rows = c.tasks.filter((x) => visible(x)).sort(compareSchedule),
    filtered = rows.filter((x) => !c.lane || x.lane === c.lane);

  const unlinked = c.scopes.filter((t) => t.status === '未关联').length;
  const errors = c.scopes.flatMap((t) => [...t.errors, ...(t.status === '进度读取失败' ? [t.status] : [])]);
  const linked = c.scopes.filter((t) => t.live || t.status === '暂无批次').length;
  const count = [person, group, topic, goal].filter(Boolean).length;
  $('filters').hidden = c.view === 'center' && !c.filtersOpen;
  $('filtersToggle').hidden = c.view !== 'center';
  $('filtersToggle').setAttribute('aria-expanded', String(!$('filters').hidden));
  $('filtersToggle').textContent = count ? `筛选 · ${count}` : '筛选';
  $('reset').hidden = c.view === 'center' && !count && !term;
  const chips = $('filterChips');
  chips.hidden = c.view !== 'center' || c.filtersOpen || !count;
  chips.replaceChildren();
  if (!chips.hidden)
    for (const name of ['person', 'group', 'topic', 'goal']) {
      const field = $(name);
      if (!field.value) continue;
      const text = field.selectedOptions[0].text;
      const chip = button(
        text + ' ×',
        () => {
          field.value = '';
          field.onchange();
        },
        'chip',
      );
      ariaLabel(chip, '移除筛选 ' + text);
      appendTo(chips, chip);
    }
  $('coverage').textContent = `对话 ${linked}/${c.scopes.length} 已关联 · ${unlinked} 未关联 · 查看与关联`;
  $('warning').textContent = [c.error, errors.length ? `${errors.length} 处异常，展开对话查看。` : ''].join(
    '',
  );
  $('warning').hidden = !$('warning').textContent;
  if ($('connections').open) drawScopes(c);
  updateRoutes(c);
  $('backCenter').hidden = !c.back || c.view === 'center';
  $('stages').hidden = c.view !== 'tasks';
  const root = $('content');
  const folds = new Map([...root.querySelectorAll('[data-fold]')].map((el) => [el.dataset.fold, el.open]));
  function replace(ui) {
    for (const el of ui.querySelectorAll('[data-fold]'))
      if (folds.has(el.dataset.fold)) el.open = folds.get(el.dataset.fold);
    root.replaceChildren(ui);
    renderDetail(c, false, fresh);
  }
  if (c.view === 'center') {
    replace(center(c, rows, { person, term }));
    return;
  }
  if (c.view === 'load') {
    replace(workload(c, rows));
    return;
  }
  if (c.view === 'history') {
    replace(timeline(c, visible));
    return;
  }
  const groups = new Map(Object.keys(lanes).map((k) => [k, rows.filter((x) => x.lane === k)]));
  $('stages').replaceChildren(
    ...Object.entries({ '': '全部', ...lanes }).map(([id, label]) => {
      const btn = button(
        '',
        () => {
          c.lane = c.lane === id ? '' : id;
          draw(c);
        },
        '',
      );
      btn.dataset.lane = id;
      pressed(btn, c.lane === id);
      appendTo(btn, strongText(String(id ? groups.get(id).length : rows.length)), spanText(label));
      return btn;
    }),
  );
  const grid = node('div');
  grid.id = 'lanes';
  for (const [id, items] of groups) {
    if (!items.length || (c.lane && c.lane !== id)) continue;
    const column = sectionBox('', 'lane');
    column.dataset.lane = id;
    appendTo(column, titleText(`${lanes[id]} · ${items.length}`), ...items.map((x) => taskCard(c, x)));
    appendTo(grid, column);
  }
  if (!filtered.length)
    appendTo(
      grid,
      paragraph(
        !c.scopes.length ? '请先在 Bots 创建成员。' : '没有匹配的任务。可展开对话核对关联或清除筛选。',
      ),
    );
  replace(grid);
}
