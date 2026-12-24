// Compare saved, ordered rosters. Read only the last verifiable team receipt
// per conversation. Never assume an unlinked conversation is idle.
function clearStaffing() {
  $('staffing').open = false;
  $('ranking').replaceChildren();
  $('needs').replaceChildren();
  $('compareTeams').disabled = true;
}
function prepareStaffing(c) {
  clearStaffing();
  if (c.tab !== 'execute' || !selectedGoal(c) || c.dirty || !c.current) return;
  $('compareTeams').disabled = false;
  c.tasks.forEach(({ role }, i) => {
    const label = node('label', '', 'line'),
      input = node('select');
    input.setAttribute('aria-label', `步骤 ${i + 1} 最低工具`);
    for (const policy of policies) input.add(new Option(permissions[policy], policy));
    input.onchange = () => {
      $('ranking').replaceChildren();
    };
    label.append(node('span', `#${i + 1} ${role}`), input);
    $('needs').append(label);
  });
}
function rankTeams(c, t, item, load) {
  const needs = [...$('needs').querySelectorAll('select')].map((el) => policies.indexOf(el.value));
  return byLoad(c, t, c.tasks, item, load, needs);
}
function byLoad(c, t, tasks, item, load, needs = []) {
  const teams = teamOptions(c, t, tasks, item.text);
  for (const option of teams) {
    option.reasons = option.bots.map((bot, i) => {
      const stats = load.byBot.get(bot.key),
        limit = limits(t, bot);
      return { ...stats, limit, gap: limit < needs[i], fit: option.scores[i] };
    });
    option.gaps = option.reasons.filter((r) => r.gap).length;
    option.unknown = option.reasons.filter((r) => !r.busy && (!r.observed || r.uncertain)).length;
    option.busy = option.reasons.reduce((n, r) => n + r.busy, 0);
    option.history = option.reasons.reduce((n, r) => n + r.prior + r.delivered, 0);
  }
  return teams.sort((a, b) => a.gaps - b.gaps || compareFit(a, b));
}
function loadSignature(teams) {
  return canonical(teams.map((o) => [o.group.id, o.reasons]));
}
async function compareTeams(c) {
  const t = currentScope(c),
    item = selectedGoal(c),
    box = $('ranking');
  box.replaceChildren();
  if (!t || !item || c.dirty || !c.current) throw Error('请选择已保存模板和待办。');
  const verify = async () => {
    await checkQueue(c, t);
    if (
      !builtins.includes(c.current) &&
      !(await templates(c)).some((x) => canonical(x) === canonical(c.current))
    )
      throw Error('模板已更新，请重新读取。');
    const stats = await sampleLoad(c);
    await checkQueue(c, t);
    check(c);
    return { stats, teams: rankTeams(c, t, item, stats) };
  };
  const { stats, teams } = await verify();
  check(c);
  const { parallel } = decode(c.current),
    first = c.tasks.filter((task) => !task.deps.length).length;
  box.append(
    node('strong', `首批预计 ${Math.min(first, parallel)} 个并行 · 上限 ${parallel}`),
    node(
      'small',
      !stats.sources && !stats.unknown
        ? '暂无团队回执，当前负载未知。'
        : `已核对 ${stats.linked}/${stats.sources} 份团队记录 · ${stats.unknown} 份未知。历史交付不能证明当前空闲。`,
    ),
  );
  if (!teams.length)
    return box.append(
      node('p', `没有可用的 ${c.tasks.length} 人团队。请在 Bots 保存对应人数的团队，或手动按角色分工。`),
    );
  box.append(
    node(
      'small',
      '优先满足权限和能力覆盖，再比较已知占用数、能力得分与交付记录。历史仅计关联团队整批交付，不能代表个人成功率。',
    ),
  );
  const top = teams[0];
  for (const [index, o] of teams.entries()) {
    const card = node('article'),
      same = o.group.id === $('team').value;
    const title = o.gaps
      ? '权限不足'
      : o.missing
        ? '需核对能力'
        : index
          ? '备选'
          : o.unknown
            ? '需核对负载'
            : '优先核对';
    card.append(
      row(
        node('strong', o.group.name),
        node('small', title, o.gaps ? 'error' : !index && !o.missing && !o.unknown ? 'recommended' : ''),
      ),
      node(
        'small',
        `匹配 ${o.bots.length - o.missing}/${o.bots.length} 步 · 已知占用 ${o.busy} 项${o.unknown ? ` · ${o.unknown} 人未知` : ''}`,
      ),
    );
    o.bots.forEach((bot, i) => {
      const r = o.reasons[i];
      const step = node('div', '', 'member');
      step.append(
        row(
          node('span', `#${i + 1} ${c.tasks[i].role} → ${bot.name}`),
          node('small', permissions[policies[r.limit]] + (r.gap ? ' · 不足' : ''), r.gap ? 'error' : ''),
        ),
        node(
          'small',
          [
            r.fit ? '能力得分 ' + r.fit : '能力待核对',
            r.busy ? `占用 ${r.busy} 项` : !r.observed || r.uncertain ? '负载未知' : '未见占用',
            r.delivered ? `当前交付 ${r.delivered}` : '',
            r.prior ? `参与历史交付 ${r.prior} 批` : '',
            index && !r.gap && r.fit > 0 && top.bots[i].key !== bot.key ? '可替补 ' + top.bots[i].name : '',
          ]
            .filter(Boolean)
            .join(' · '),
        ),
      );
      card.append(step);
    });
    if (!o.gaps)
      card.append(
        same
          ? node('small', '当前选择')
          : button(
              '选用并重新核对',
              () =>
                act(c, async () => {
                  const fresh = await verify();
                  check(c);
                  if (
                    loadSignature(fresh.teams) !== loadSignature(teams) ||
                    fresh.stats.unknown !== stats.unknown
                  ) {
                    box.replaceChildren();
                    throw Error('团队负载已变化，请重新比较。');
                  }
                  $('team').value = o.group.id;
                  assign(c);
                  box.replaceChildren();
                  message('已选择 ' + o.group.name + '。工具已重置为只读或无工具，请逐项核对。');
                }),
              '',
            ),
      );
    box.append(card);
  }
}
$('compareTeams').onclick = () => act(ctx, () => compareTeams(ctx));
