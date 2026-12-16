// The dashboard stores no organization of its own. Membership comes from
// ordered rosters. One person can contribute to several independent teams.
function closeOrganization() {
  const box = $('org');
  box.hidden = true;
  box.replaceChildren();
  if (ctx) ctx.orgLoad = null;
}
function configureMember(c, id, scene) {
  if (c.handling || c.busy || !$('composeGoal').hidden) return;
  c.matchGoal = { owner: id, scene, load: scene ? c.orgLoad : null, text: scene ? $('orgTask').value : '' };
  setView(c, 'caps');
}
function memberships(c, id) {
  return c.bots.flatMap((owner) =>
    (owner.teams || []).filter((g) => g.members.includes(id)).map((g) => ({ owner, g })),
  );
}
function openOrganization(c) {
  const box = $('org');
  if (!c.bots.length) return;
  box.hidden = false;
  const scene = capField(
    box,
    '组队场景',
    'orgScene',
    teamScenes().map((x) => [x.name, x.name]),
    '交付小组',
  );
  const lead = capField(
    box,
    '发起人',
    'orgOwner',
    c.bots.map((b) => [b.name, b.key]),
    $('filterBot').value || c.bots[0].key,
  );
  const keyword = capField(box, '任务关键词 · 可选', 'orgTask', null, '');
  keyword.maxLength = 160;
  const report = node('section'),
    matrix = node('details'),
    table = node('section'),
    summary = node('summary', '成员能力矩阵');
  matrix.id = 'orgMatrix';
  matrix.append(summary, table);
  const update = button('核对团队运行', () =>
    operate(c, async () => {
      c.orgLoad = null;
      draw();
      renderDesk(c);
      const load = await teamSnapshot(c);
      if (!box.hidden && c.view === 'teams' && update.isConnected) {
        c.orgLoad = load;
        draw();
        renderDesk(c);
        notice('已核对团队回执。点击「核对团队运行」可重新采样。');
      }
    }),
  );
  const build = button('按场景组队', () => configureMember(c, lead.value, scene.value), 'primary');
  box.append(line(update, build), report, matrix);
  function draw() {
    report.replaceChildren();
    table.replaceChildren();
    const owner = c.bots.find((b) => b.key === lead.value),
      slots = teamScenes().find((x) => x.name === scene.value).slots;
    const load = c.orgLoad,
      { ids, candidates } = matchRoles(c.bots, slots, keyword.value.trim(), owner, load);
    const gaps = ids.filter(
      (key, i) => !key || !candidates[i][c.bots.findIndex((b) => b.key === key)],
    ).length;
    report.append(
      line(
        node('strong', `${scene.value} · ${slots.length} 岗`),
        node('small', gaps ? `${gaps} 岗待核对` : '岗位均有匹配', gaps ? 'error' : 'on'),
      ),
    );
    slots.forEach((slot, i) => {
      const k = c.bots.findIndex((b) => b.key === ids[i]),
        b = c.bots[k];
      const row = node('div', '', 'orgSlot');
      const status = !b
        ? capTools.indexOf(owner.tools || 'read') < capTools.indexOf(slot.tools)
          ? '发起人权限不足'
          : '没有可用人选'
        : candidates[i][k]
          ? ''
          : '仅权限符合';
      row.append(
        line(node('strong', `#${i + 1} ${slot.role}`), node('small', access[slot.tools])),
        node('span', b?.name || '待补位'),
      );
      if (status) row.append(node('small', status, 'error'));
      const alternatives = c.bots.filter(
        (other, index) => candidates[i][index] > 0 && !ids.includes(other.key),
      );
      if (alternatives.length)
        row.append(node('small', '可替补 · ' + alternatives.map((x) => x.name).join('、')));
      if (load && b) row.append(node('small', loadText(load.byBot.get(b.key))));
      report.append(row);
    });
    report.append(
      node(
        'small',
        load
          ? `核对时间 ${formatTime(load.at)} · ${loadSummary(load)}。历史仅代表参与，负载未知时请人工核对。`
          : '当前仅比较职责与工具上限。核对团队运行可加入负载和历史参与记录。',
      ),
    );
    table.append(
      node('small', '全项目成员 · 模型和资源为已保存的配置偏好。实际安装及可用权限请在「能力」核对。'),
    );
    for (const bot of c.bots) {
      const item = node('div', '', 'orgMember'),
        a = ability(bot),
        groups = memberships(c, bot.key);
      const role = a.role || '自定义',
        tools = access[bot.tools || 'read'];
      item.append(
        line(
          node('strong', bot.name),
          button('配置能力', () => configureMember(c, bot.key), 'plain'),
        ),
      );
      for (const [label, value] of [
        ['职责', role + ' · ' + tools],
        ['模型', bot.model ? bot.model.provider + ' / ' + bot.model.id : '会话默认'],
        ['标签', a.tags?.join(' · ')],
        ['技能', a.skills?.join(' · ')],
        ['Package', a.pack],
        ['归属', groups.map(({ owner, g }) => `${owner.name} / ${g.name}`).join('、')],
        ['负载', loadText(load?.byBot.get(bot.key))],
      ]) {
        const cell = node('div', '', 'orgCell');
        cell.append(node('small', label), node('span', value || '—'));
        item.append(cell);
      }
      table.append(item);
    }
  }
  lead.onchange = scene.onchange = draw;
  keyword.oninput = draw;
  draw();
}
function teamStructure(c, owner, g, members, card) {
  const tree = node('section', '', 'orgTree');
  members.forEach((m, i) => {
    if (!m) {
      tree.append(node('small', `#${i + 1} 成员已删除`, 'error'));
      return;
    }
    const title = `#${i + 1} ${m.name}`;
    const nodeRow = node('div', '', 'orgBranch');
    nodeRow.append(
      line(
        button(title, () => configureMember(c, m.key), 'plain'),
        node('small', m.ability?.role || '自定义'),
      ),
    );
    const extra = memberships(c, m.key).filter((x) => x.g !== g);
    if (extra.length)
      nodeRow.append(
        node('small', '同时参与 · ' + extra.map((x) => x.owner.name + ' / ' + x.g.name).join('、')),
      );
    tree.append(nodeRow);
  });
  card.append(tree);
  if (!c.orgLoad) return;
  const evidence = c.orgLoad.evidence.filter(
    (e) => e.team === g.id && c.scopes.some((t) => t.name === e.source && t.bot === owner),
  );
  const workers = evidence.flatMap((e) => e.workers || []);
  const issue = workers.filter((w) => needs(w) || w.pending).length,
    done = workers.filter((w) => !w.pending && w.state === 'done').length;
  if (!evidence.length) card.append(node('small', '暂无可核对的团队记录。'));
  if (workers.length) {
    const progress = node('progress');
    progress.max = workers.length;
    progress.value = done;
    progress.setAttribute('aria-label', '已交付分工');
    card.append(
      line(
        node('strong', `当前交付 ${done}/${workers.length}`),
        node('small', `待协调 ${issue} 项`, issue ? 'error' : ''),
      ),
      progress,
    );
  }
  for (const e of evidence) {
    const t = c.scopes.find((t) => t.name === e.source);
    if (e.prior)
      card.append(
        node(
          'small',
          `历史整批交付 · ${t.title} · ${e.batch}` +
            (Number.isSafeInteger(e.updated) && e.updated > 0 && e.updated <= 8640000000000000
              ? ' · ' + formatTime(e.updated)
              : ''),
        ),
      );
    else {
      const list = node('details');
      list.append(node('summary', `${t.title} · ${e.batch}`));
      e.workers.forEach((w, i) => {
        const row = line(
          node('span', members[i].name),
          node('small', w.pending ? '待确认' : states[w.state]),
        );
        if (!w.pending && needs(w))
          row.append(
            button(
              '核对进度',
              () => {
                if (c.handling || !$('composeGoal').hidden) return;
                $('filterBot').value = owner.key;
                $('searchDesk').value = '';
                setView(c, 'work');
              },
              'plain',
            ),
          );
        list.append(row);
      });
      card.append(list);
    }
  }
}
