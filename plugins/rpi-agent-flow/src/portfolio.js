// The project view owns one ephemeral read grant. Switching views never restores it.
const inProject = (c) => ctx === c && c.view === 'project';
function projectMessage(text = '', error = false) {
  $('projectStatus').textContent = text;
  $('projectStatus').className = error ? 'error' : '';
}
function projectMode(c, open) {
  c.view = open ? 'project' : 'long';
  $('conversationPlan').hidden = open;
  $('portfolio').hidden = !open;
  $('conversationTab').setAttribute('aria-pressed', String(!open));
  $('projectTab').setAttribute('aria-pressed', String(open));
  message();
}
function projectBusy(c, value) {
  if (!inProject(c)) return;
  c.saving = value;
  $('planPage').setAttribute('aria-busy', String(value));
  $('portfolio').inert = $('reload').disabled = $('conversationTab').disabled = value;
}
function pauseProject(c, reason = '已暂停') {
  clearTimeout(c.checkTimer);
  if (c.run && reason === '已暂停') projectMessage('检查已停止，显示上次结果。');
  c.run = null;
  $('checkStatus').textContent = reason;
  $('pauseProject').disabled = true;
  $('checkBudget').disabled = $('checkProject').disabled = false;
}
function resetProject(c) {
  projectMode(c, false);
  $('portfolio').inert = $('conversationTab').disabled = false;
  $('planPage').setAttribute('aria-busy', 'false');
  for (const id of [
    'projectDraft',
    'projectSource',
    'projectItem',
    'projectLog',
    'projectRows',
    'projectSummary',
  ])
    $(id).replaceChildren();
  $('projectGoal').value = $('projectNote').value = '';
  $('projectEditor').hidden = true;
  $('projectReport').hidden = false;
  $('projectChecks').hidden = $('projectJournal').hidden = true;
  $('checkBudget').value = '1';
  pauseProject(c, '未授权');
  projectMessage();
}
function canLeave(c) {
  if (c.saving) return false;
  if (c.draft || $('projectNote').value) {
    projectMessage(c.draft ? '请先保存或取消编辑。' : '请先保存或清空决策草稿。', true);
    return false;
  }
  return true;
}
function leaveProject(c, target, id) {
  if (!inProject(c) || !canLeave(c)) return;
  pauseProject(c);
  projectMode(c, false);
  if (target) $('longSource').value = target;
  select(c, id);
}
$('conversationTab').onclick = () => leaveProject(ctx);
$('projectTab').onclick = async () => {
  const c = ctx,
    s = c.long;
  if (inProject(c) || !onLong(s) || s.editing || s.reading || s.loading || s.busy) return;
  if (s.grant) return longNote(s, '请先暂停自动复盘。', true);
  if ($('longBody').querySelector('textarea[data-dirty]'))
    return longNote(s, '请先处理对话草稿，或重新读取后再切换。', true);
  clearTimeout(timer);
  c.long = null;
  projectMode(c, true);
  projectBusy(c, true);
  $('checkBudget').value = '1';
  c.plan = undefined;
  c.rendered = null;
  $('projectSummary').replaceChildren();
  $('projectRows').replaceChildren();
  $('projectLog').replaceChildren();
  $('projectJournal').hidden = $('projectChecks').hidden = true;
  $('editProject').disabled = true;
  pauseProject(c, '未授权');
  projectMessage('读取项目计划…');
  try {
    const p = await readProject(c);
    check(c);
    c.plan = p;
    c.observed = new Map();
    $('editProject').disabled = false;
    if (!p) {
      $('projectSummary').append(
        node('strong', '连接已有任务'),
        node('p', '为多个对话设置共同目标和交付顺序。原有待办、工作流和长期目标保持独立。'),
      );
      projectMessage();
      return;
    }
    $('projectChecks').hidden = false;
    startChecks(c, 1, true);
  } catch (e) {
    if (inProject(c)) projectMessage(e.message, true);
  } finally {
    projectBusy(c, false);
  }
};
$('longBody').addEventListener('input', (e) => {
  if (e.target.tagName === 'TEXTAREA') e.target.toggleAttribute('data-dirty', !!e.target.value);
});
function startChecks(c, n, restore = false) {
  if (!inProject(c) || !c.plan || c.run || c.draft || ![1, 3, 6].includes(n)) return;
  if (document.hidden) {
    projectMessage('页面不可见，返回后请手动检查。');
    pauseProject(c);
    return;
  }
  const run = (c.run = { left: n });
  const active = () => inProject(c) && c.run === run && !document.hidden;
  $('pauseProject').disabled = false;
  $('checkBudget').disabled = $('checkProject').disabled = true;
  async function tick() {
    if (!active()) return;
    run.left--;
    $('checkStatus').textContent = restore ? '正在恢复' : '正在检查';
    try {
      const snapshot = await projectSnapshot(c, c.plan, active);
      if (!active()) return;
      snapshot.rows.forEach((x, i) => {
        const key = refKey(c.plan.links[i]);
        if (x.item?.batch && !c.observed.has(key)) c.observed.set(key, x.item.batch);
      });
      const signature = canonical([c.plan, snapshot]);
      if (c.rendered !== signature) {
        renderProject(c, snapshot);
        c.rendered = signature;
      }
      const risk = snapshot.rows.some((x) => x.phase === 'risk' || x.gap);
      projectMessage('最近核对 · ' + formatTime(Date.now()) + (risk ? ' · 需人工处理' : ''), risk);
      if (risk || !run.left || snapshot.rows.every((x) => x.phase === 'complete')) {
        pauseProject(c, risk ? '风险暂停' : restore ? '已恢复 · 未授权' : '检查结束');
        return;
      }
      $('checkStatus').textContent = `剩余 ${run.left} 次`;
      c.checkTimer = setTimeout(tick, 15000);
    } catch (e) {
      if (!active()) return;
      pauseProject(c, '异常暂停');
      c.rendered = null;
      projectMessage(e.message, true);
      $('projectSummary').replaceChildren(node('p', '请重新读取并核对项目。'));
      $('projectRows').replaceChildren();
      $('projectLog').replaceChildren();
    }
  }
  tick();
}
$('checkProject').onclick = () => startChecks(ctx, Number($('checkBudget').value));
$('pauseProject').onclick = () => pauseProject(ctx);
function renderProject(c, { rows, events }) {
  const p = c.plan,
    box = $('projectSummary'),
    list = $('projectRows'),
    log = $('projectLog');
  const done = rows.filter((x) => x.phase === 'complete').length;
  const bar = node('progress');
  bar.max = rows.length;
  bar.value = done;
  bar.setAttribute('aria-label', '项目交付进度');
  const metrics = node('div', '', 'metrics');
  for (const [value, label] of [
    [`${done}/${rows.length}`, '已交付'],
    [rows.filter((x) => x.phase === 'blocked').length, '等前置'],
    [rows.filter((x) => x.phase === 'risk' || x.gap).length, '需核对'],
  ]) {
    const cell = node('div');
    cell.append(node('strong', String(value)), node('small', label));
    metrics.append(cell);
  }
  const graph = projectGraph(p, rows, (i) => {
    const card = list.children[i];
    card.tabIndex = -1;
    card.focus();
    card.scrollIntoView({ block: 'center' });
  });
  const previous = box.querySelector('.projectGraph[open]');
  if (previous) {
    graph.open = true;
    graph.querySelectorAll('div button')[previous.dataset.node]?.click();
  }
  box.replaceChildren(
    node('h2', p.objective, 'info'),
    metrics,
    rows.some((x) => x.gap) ? node('strong', '计划待补齐 · 仅统计已关联项', 'error') : bar,
    graph,
    node('small', '依赖仅作提示。时间线、负载、周报和归档见「Bot 收件箱 → 项目报告」。'),
  );
  list.replaceChildren();
  rows.forEach((x, i) => {
    const r = p.links[i],
      t = scoped(c, r.source),
      card = node('article');
    card.dataset.phase = x.phase;
    card.append(
      line(node('strong', `#${i + 1} · ${t ? brief(t) : '来源失效'}`), node('small', x.team || '')),
      node('div', x.item?.text || '原任务不可用', 'info'),
    );
    if (x.gap) card.append(node('strong', x.gap, 'error'));
    if (x.objective) card.append(node('small', `里程碑 ${x.number} · ${x.objective}`));
    if (x.item?.batch || r.batch) card.append(node('small', '批次 ' + (x.item?.batch || r.batch)));
    if (r.deps.length)
      card.append(
        node(
          'small',
          '前置 ' + r.deps.map((d) => `#${d} ${x.wait.includes(d) ? '未满足' : '已交付'}`).join(' · '),
        ),
      );
    card.append(node('strong', x.label, x.phase === 'risk' ? 'error' : x.phase === 'complete' ? 'on' : ''));
    if (timeOk(x.item?.due)) card.append(node('small', '截止 ' + formatTime(x.item.due)));
    if (x.people) card.append(node('small', x.people.join(' / ')));
    if (t) card.append(button('查看对话规划', () => leaveProject(c, t.name, r.id), 'plain'));
    list.append(card);
  });
  $('projectJournal').hidden = false;
  const expanded = new Set([...log.querySelectorAll('details[open]')].map((el) => el.dataset.work));
  log.replaceChildren();
  for (const [i, x] of rows.entries())
    if (x.work) {
      const record = detail(`#${i + 1} · ${x.team || '当前分工'} · ${x.item.batch}`, x.work.join('\n'));
      record.dataset.work = refKey(p.links[i]) + '/' + x.item.batch;
      record.open = expanded.has(record.dataset.work);
      record.append(node('small', '时间相对批次启动，单位为毫秒。'));
      log.append(record);
    }
  for (const e of events) {
    const card = node('article');
    card.append(
      line(node('strong', e.title), node('small', new Date(e.at).getFullYear() + ' · ' + formatTime(e.at))),
      node('p', e.body, 'info'),
    );
    log.append(card);
  }
  if (!log.childElementCount) log.append(node('small', '暂无关联的派发、交接或复盘记录。'));
}
async function projectEdit(fn) {
  const c = ctx;
  if (!inProject(c) || c.saving || c.plan === undefined) return;
  pauseProject(c);
  projectBusy(c, true);
  projectMessage();
  try {
    await profiles(c);
    if (canonical(await readProject(c)) !== canonical(c.plan))
      throw Error('其他窗口已修改项目计划，请重新读取。');
    check(c);
    await fn(c);
  } catch (e) {
    if (inProject(c)) projectMessage(e.message, true);
  } finally {
    projectBusy(c, false);
  }
}
function projectOptions(c) {
  const source = $('projectSource').value,
    s = c.catalog.get(source),
    field = $('projectItem');
  field.replaceChildren();
  for (const { item, number, mismatch } of s?.choices.values() || []) {
    if (mismatch || item.ticket || item.take || c.draft.some((r) => r.source === source && r.id === item.id)) continue;
    field.add(new Option((number ? '阶段 ' + number + ' · ' : '') + shortTitle(item.text), item.id));
  }
  $('attachItem').disabled = !field.length || c.draft.length >= 12;
  if (!field.length) field.add(new Option('没有其他可关联目标', ''));
}
function drawDraft(c) {
  const list = $('projectDraft');
  list.replaceChildren();
  const names = [];
  c.draft.forEach((r, i) => {
    const s = c.catalog.get(r.source),
      item = matchLink(s, r)?.item,
      card = node('article');
    const title = `#${i + 1} · ${item ? brief(s.t) + ' · ' + shortTitle(item.text) : '记录失效，请移除后重新选择'}`;
    names.push(title);
    const remove = button('移除', () => {
      if (c.draft.some((x) => x.deps.includes(i + 1)))
        return projectMessage('请先取消后续任务对该项的依赖。', true);
      c.draft.splice(i, 1);
      for (const x of c.draft) x.deps = x.deps.map((d) => (d > i + 1 ? d - 1 : d));
      projectMessage();
      drawDraft(c);
    });
    card.append(line(node('strong', title), remove));
    if (item) card.append(detail('核对原任务 · ' + (item.batch || '待派发'), item.text));
    const gap = missingStage(s, r, c.draft);
    if (gap) {
      const { number, step, previous } = gap;
      const preceding = c.draft.findIndex((x) => x.source === r.source && x.id === previous.id);
      const next = { source: r.source, id: step.id, rev: fingerprint(step.text), deps: [preceding + 1] };
      const target = matchLink(s, next)?.item;
      card.append(node('small', `阶段 ${number} 未关联 · ${shortTitle(step.text)}`, 'error'));
      if (!target || target.ticket || !matchLink(s, c.draft[preceding]))
        card.append(node('small', '请先核对阶段队列和批次回执。'));
      else if (c.draft.length >= 12) card.append(node('small', '项目已满，请先整理关联。'));
      else card.append(button(`关联阶段 ${number}`, () => {
        c.draft.push(next);
        projectMessage(`已加到草稿，前置为 #${preceding + 1}。请核对依赖后保存。`);
        drawDraft(c);
        list.lastElementChild.scrollIntoView({ block: 'nearest' });
      }));
    }
    if (i) {
      const deps = node('details');
      deps.append(node('summary', '前置交付 · ' + (r.deps.map((d) => '#' + d).join('、') || '无')));
      for (let j = 0; j < i; j++) {
        const label = node('label', '', 'dependency'),
          pick = node('input');
        pick.type = 'checkbox';
        pick.checked = r.deps.includes(j + 1);
        pick.onchange = () => {
          r.deps = Array.from(deps.querySelectorAll('input'), (el, n) => (el.checked ? n + 1 : 0)).filter(
            Boolean,
          );
          deps.firstChild.textContent = '前置交付 · ' + (r.deps.map((d) => '#' + d).join('、') || '无');
        };
        label.append(pick, node('span', names[j]));
        deps.append(label);
      }
      card.append(deps);
    }
    list.append(card);
  });
  projectOptions(c);
}
$('editProject').onclick = () =>
  projectEdit(async (c) => {
    if ($('projectNote').value) throw Error('请先保存或清空决策草稿。');
    c.catalog = new Map();
    let cursor = 0;
    async function read() {
      while (cursor < c.scopes.length) {
        check(c);
        const t = c.scopes[cursor++];
        try {
          c.catalog.set(t.name, await projectSource(c, t));
        } catch {
          check(c);
          c.catalog.set(t.name, { t, choices: new Map(), error: true });
        }
      }
    }
    await Promise.all([read(), read(), read()]);
    check(c);
    c.draft = (c.plan?.links || []).map((r) => ({ ...r, deps: [...r.deps] }));
    $('projectGoal').value = c.plan?.objective || '';
    $('projectSource').replaceChildren(
      ...c.scopes.map(
        (t) =>
          new Option(
            brief(t) +
              (c.scopes.some((v) => v !== t && brief(v) === brief(t)) ? ' · ' + t.name : '') +
              (c.catalog.get(t.name).error ? ' · 读取失败' : ''),
            t.name,
          ),
      ),
    );
    $('projectSource').value = $('longSource').value;
    $('projectReport').hidden = $('editProject').hidden = true;
    $('projectEditor').hidden = false;
    drawDraft(c);
    $('projectGoal').focus();
  });
$('projectSource').onchange = () => projectOptions(ctx);
$('attachItem').onclick = () => {
  const c = ctx,
    source = $('projectSource').value,
    id = $('projectItem').value;
  const { item } = c.catalog.get(source).choices.get(id);
  c.draft.push({
    source,
    id,
    rev: fingerprint(item.text),
    ...(item.batch && { batch: item.batch }),
    deps: [],
  });
  projectMessage();
  drawDraft(c);
};
function finishProjectEdit(c) {
  c.draft = c.catalog = null;
  $('projectEditor').hidden = true;
  $('projectReport').hidden = $('editProject').hidden = false;
  for (const id of ['projectDraft', 'projectSource', 'projectItem']) $(id).replaceChildren();
  $('projectGoal').value = '';
}
$('discardProject').onclick = () => {
  finishProjectEdit(ctx);
  projectMessage();
};
async function saveProject(c, next) {
  await profiles(c);
  check(c);
  await commit(c, projectPlanKey(c), c.plan, checkedProject(c, next), null);
  check(c);
  c.plan = next;
  if (c.draft) c.observed = new Map();
  c.rendered = null;
  $('projectSummary').replaceChildren(node('h2', next.objective));
  $('projectRows').replaceChildren();
  $('projectLog').replaceChildren();
  finishProjectEdit(c);
  $('projectNote').value = '';
  $('projectChecks').hidden = false;
  projectMessage('已保存，正在核对进度…');
  startChecks(c, 1, true);
}
$('saveProject').onclick = () =>
  projectEdit(async (c) => {
    const objective = $('projectGoal').value.trim();
    if (!textOk(objective) || bytes(objective) > 600 || !c.draft.length)
      throw Error('请填写 1–600 字节的项目目标并关联任务。');
    const checked = new Map(),
      links = [];
    for (const r of c.draft) {
      const t = scoped(c, r.source);
      if (!t) throw Error('来源已移除，请调整计划。');
      if (!checked.has(r.source)) checked.set(r.source, await projectSource(c, t));
      const item = matchLink(checked.get(r.source), r)?.item;
      if (
        !item ||
        canonical(checked.get(r.source).long) !== canonical(c.catalog.get(r.source).long) ||
        item.ticket ||
        canonical(item) !== canonical(matchLink(c.catalog.get(r.source), r)?.item)
      )
        throw Error('任务已变化，请重新选择。');
      links.push({ ...r, ...(item.batch && { batch: item.batch }) });
    }
    await saveProject(c, {
      project: c.project,
      objective,
      links,
      updated: Date.now(),
      notes: c.plan?.notes || [],
    });
  });
$('saveNote').onclick = () =>
  projectEdit(async (c) => {
    const text = $('projectNote').value.trim(),
      at = Date.now();
    if (!textOk(text) || bytes(text) > 360) throw Error('决策限 1–360 字节。');
    if (c.plan.notes.length >= 20 || c.plan.notes.some((n) => n.text === text))
      throw Error('决策重复或已达 20 条。');
    await saveProject(c, { ...c.plan, updated: at, notes: [{ at, text }, ...c.plan.notes] });
  });
