// Only this mounted view owns its timer, selections and review grant.
let session;
const onLong = (s) => !!s && session === s && ctx === s.c;
const longNote = (s, text, bad = false) => {
  if (!onLong(s)) return;
  $('cycleState').textContent = text;
  $('cycleState').className = bad ? 'error' : '';
};
function reset() {
  clearTimeout(session?.timer);
  session = null;
  $('cycle').hidden = $('cycleBudget').hidden = true;
  $('tabs').hidden = $('browse').hidden = false;
  $('reload').disabled = false;
  for (const id of ['cycleSource', 'cycleState', 'cycleBalance', 'feedback', 'cycleActions'])
    $(id).replaceChildren();
}
function reflectBusy() {
  const s = session;
  if (!onLong(s)) return;
  const busy = !!(s.busy || s.reading),
    locked = busy || !!s.grant || !!s.dirty;
  $('cycle').setAttribute('aria-busy', String(busy));
  $('cycleSource').disabled = $('cycleBack').disabled = locked;
  $('cycleRefresh').disabled = $('cycleLink').disabled = locked || !s.t;
  $('cycleActions').inert = busy;
  $('cycleBudget').hidden = !s.grant;
  $('cycleBalance').textContent = `剩余 ${s.remaining} 轮 · ${s.checks} 次检查`;
}
function stop(s, reason) {
  if (!onLong(s)) return;
  clearTimeout(s.timer);
  s.checks = 0;
  s.grant = null;
  s.remaining = 0;
  longNote(s, reason);
  drawLong(s);
}
$('cycleStop').onclick = () => stop(session, '已暂停。进行中的请求可能计费，未返回的建议不会采用。');
function suspend() {
  if (session?.grant) stop(session, '页面已离开，授权结束。返回后请重新核对。');
}
addEventListener('pagehide', suspend);
document.addEventListener('visibilitychange', () => {
  if (document.hidden) suspend();
});
$('teamReview').onclick = () => {
  const c = ctx;
  if (!c?.ready || c.busy || session) return;
  $('tabs').hidden = $('browse').hidden = true;
  $('cycle').hidden = false;
  $('reload').disabled = true;
  message();
  const pick = $('cycleSource');
  pick.replaceChildren(
    new Option('选择已跟踪长期目标的对话', ''),
    ...c.targets.map((t) => new Option(t.title, t.source)),
  );
  pick.value = $('target').value || '';
  selectSource();
};
$('cycleBack').onclick = () => {
  if ($('cycleBack').disabled) return;
  reset();
  message();
  $('teamReview').focus();
};
$('cycleSource').onchange = selectSource;
function selectSource() {
  const c = ctx,
    t = c.targets.find((t) => t.source === $('cycleSource').value);
  clearTimeout(session?.timer);
  c.verifyRoute = verifyRoute;
  const s = (session = {
    c,
    t: t && { ...t, name: t.source, items: [] },
    key: t && 'flow.long.v1:' + t.source,
    inspect,
    remaining: 0,
    checks: 0,
    refs: [],
    rounds: 1,
    limit: 6,
  });
  $('feedback').replaceChildren();
  $('cycleActions').replaceChildren();
  longNote(s, '');
  reflectBusy();
  if (t) readStage(s);
  else longNote(s, '请先在 Bot 规划或工作台跟踪一个长期目标。只读取选中的来源。');
}
$('cycleRefresh').onclick = () => readStage(session);
$('cycleLink').onclick = () =>
  run(session, async (s) => {
    const { bot, name, title } = s.t;
    await profiles(s.c);
    assertLong(s);
    const res = await call('bot-open', {
      key: name.split(':')[0],
      title: 'Bot · ' + title.split(' · ').slice(0, -1).join(' · '),
      model: bot.model,
      tools: bot.tools || 'read',
    });
    if (!res?.opened) throw Error('未确认打开来源对话。');
    longNote(s, '来源已关联，请核对进度。');
  });
function teamList(s) {
  const teams = s.t.bot.teams || [];
  if (!Array.isArray(teams) || new Set(teams.map((g) => g?.id)).size !== teams.length)
    throw Error('团队配置异常，请核对成员。');
  return teams.filter(
    (g) =>
      idOk(g?.id) &&
      textOk(g.name) &&
      Array.isArray(g.members) &&
      g.members.length >= 2 &&
      g.members.length <= 8 &&
      new Set(g.members).size === g.members.length &&
      g.members.every((k) => s.c.bots.some((b) => b.key === k && validAbility(b.ability))),
  );
}
function roster(s, id) {
  if (!id) return [];
  const g = teamList(s).find((g) => g.id === id);
  if (!g) throw Error('团队已变化。');
  return g.members.map((k) => {
    const bot = s.c.bots.find((b) => b.key === k),
      { role, tags, tools } = slotOf(bot);
    return { name: bot.name, role, tags, tools: access[tools] };
  });
}
function checkBatch(s, b, receipt) {
  if (
    !b ||
    !Array.isArray(b.workers) ||
    !b.workers.length ||
    b.workers.length > 8 ||
    b.workers.some(
      (w) =>
        !textOk(w?.role) ||
        !Number.isInteger(w.attempt) ||
        w.attempt < 1 ||
        !Object.hasOwn(states, w.state),
    )
  )
    throw Error('分工或尝试记录不完整。');
  if (
    b.integration?.error ||
    b.integration?.stale ||
    (b.integration?.verification?.status && b.integration.verification.status !== 'passed')
  )
    throw Error('合并或验收尚未确认。');
  if (receipt?.batch === b.id) {
    const team = teamList(s).find((g) => g.id === receipt.team);
    if (
      !team ||
      canonical(team.members) !== canonical(receipt.members) ||
      team.members.length !== b.workers.length ||
      roster(s, team.id).some((x, i) => x.name !== b.workers[i].role)
    )
      throw Error('团队回执与当前分工不符。');
    return team.name;
  }
}
const receiptKey = (s) => 'flow.team.v1:' + s.t.name;
// New workers may acquire their first session while preparing. Never follow
// another attempt, a different worker or a replaced session on the same grant.
function pinWorkers(grant, b, receipt) {
  if (!b) return;
  const current = b.workers.map((w) => ({ role: w.role, attempt: w.attempt, session: w.session }));
  if (
    grant.workers &&
    (grant.workers.length !== current.length ||
      grant.workers.some(
        (w, i) =>
          w.role !== current[i].role ||
          w.attempt !== current[i].attempt ||
          (w.session && w.session !== current[i].session),
      ))
  )
    throw Error('Worker 分工、会话或尝试已变化，请重新授权。');
  if (grant.receipt && canonical(receipt) !== grant.receipt) throw Error('团队回执已变化，请重新授权。');
  grant.workers = current;
  if (receipt?.batch === b.id) grant.receipt = canonical(receipt);
}

async function inspect(s, q, b) {
  const receipt = await get(s.c, receiptKey(s), null);
  assertLong(s);
  checkBatch(s, b, receipt);
  if (canonical(receipt) !== canonical(s.receipt)) throw Error('团队回执已更新。');
  if (canonical(await get(s.c, s.t.key, null)) !== canonical(q)) throw Error('队列已变化。');
  if (s.grant) {
    const g = s.grant;
    pinWorkers(g, b, receipt);
    await checkInputs(s, g);
    const key = await verifyBasis(s, q, b, g.basis);
    if (!g.basis.key) g.basis.key = key;
  }
}
async function checkInputs(s, g) {
  if (document.hidden || g !== s.grant) throw Error('本轮已暂停。');
  await profiles(s.c);
  assertLong(s);
  if (g.basis.refs.length) await syncBook(s.c);
  assertLong(s);
  if (g !== s.grant || document.hidden) throw Error('本轮已暂停。');
}
async function run(s, task) {
  if (!onLong(s) || s.busy || s.reading) return;
  s.reading = true;
  reflectBusy();
  longNote(s, '');
  try {
    await task(s);
  } catch (e) {
    if (onLong(s)) {
      stop(s, '');
      longNote(s, e.message, true);
    }
  } finally {
    if (onLong(s)) {
      s.reading = false;
      if (s.record?.intent) s.dirty = false;
      drawLong(s);
    }
  }
}
async function readStage(s) {
  const grant = s.grant;
  await run(s, async () => {
    if (grant) {
      if (!s.checks || document.hidden) throw Error('检查结束，请重新核对。');
      s.checks--;
      reflectBusy();
      await checkInputs(s, grant);
    }
    s.error = '';
    s.teamLabel = '';
    s.t.live = null;
    s.t.items = [];
    try {
      await profiles(s.c);
      assertLong(s);
      const r = await readLong(s);
      if (grant && canonical(r) !== canonical(s.record)) throw Error('长期目标已变化，已暂停。');
      if (canonical(r) !== canonical(s.record)) {
        s.draft = undefined;
        s.manual = false;
      }
      s.record = r;
      if (!r || r.closed) return;
      teamList(s);
      const q = await get(s.c, s.t.key, null),
        items = queueItems(s.c, q),
        item = items.find((i) => i.id === lastStep(r).id);
      assertLong(s);
      s.t.items = items;
      if (item?.batch) {
        const b = await call('flow-state', { source: s.t.name });
        assertLong(s);
        if (
          !b ||
          b.id !== item.batch ||
          typeof b.goal !== 'string' ||
          !(b.goal === item.text || b.goal.startsWith(item.text + '\nBot 职责与已确认的项目约定：'))
        )
          throw Error('当前批次与里程碑不匹配。');
        s.receipt = await get(s.c, receiptKey(s), null);
        if (canonical(q) !== canonical(await get(s.c, s.t.key, null))) throw Error('检查期间队列已变化。');
        await longCheck(s);
        s.t.live = b;
        s.teamLabel = checkBatch(s, b, s.receipt);
        if (r.basis) await verifyBasis(s, q, b, r.basis);
      }
      const state = currentStep(s);
      if (state.stop) throw Error(state.label);
      if (r.problem) longNote(s, r.problem, true);
      if (grant) {
        if (grant !== s.grant) return;
        if (grant.batch && grant.batch !== item?.batch) throw Error('批次回执已变化。');
        if (item?.batch) grant.batch = item.batch;
        pinWorkers(grant, s.t.live, s.receipt);
        if (state.stamp) {
          await advance(s, state);
          return;
        }
        longNote(s, '尚未完整交付，约 15 秒后再次检查。');
      }
    } catch (e) {
      s.error = e.message;
      throw e;
    }
  });
  if (!onLong(s) || !grant || grant !== s.grant) return;
  if (!s.checks || !s.remaining) return stop(s, '检查或复盘预算已用完。');
  if (!s.record?.advice) schedule(s, grant);
}
function schedule(s, grant) {
  clearTimeout(s.timer);
  s.timer = setTimeout(() => {
    if (onLong(s) && s.grant === grant) readStage(s);
  }, 15000);
}
function field(title, input) {
  const label = node('label', title);
  label.append(input);
  return label;
}
function choices(name, options, value, change) {
  const box = node('select');
  box.id = name;
  for (const [id, label] of options) box.add(new Option(label, id));
  box.value = value;
  box.onchange = () => change(box.value);
  return box;
}
function reviewInputs(s) {
  const selected = s.refs.map((rev) => rows(s.c).find((x) => x.rev === rev && x.state === 'active'));
  if (
    selected.length > 3 ||
    selected.some((x) => !x) ||
    bytes(selected.map((x) => x.text).join('\n')) > 600
  )
    throw Error('最多选择 3 条有效知识，共 600 字节。');
  const context = {
    stage: s.record.steps.length,
    limit: 6,
    team: roster(s, s.team),
    knowledge: selected.map((x) => x.text),
  };
  const previous = s.record.steps.at(-2)?.summary;
  if (textOk(previous)) context.previous = previous;
  return context;
}
function authorize(s) {
  if (!onLong(s) || s.grant || s.reading || s.busy) return;
  if (document.hidden) return longNote(s, '页面不可见，未授权。', true);
  try {
    const context = reviewInputs(s);
    if (![1, 2, 3].includes(s.rounds) || ![3, 6, 12].includes(s.limit)) throw Error('请核对检查预算。');
    s.remaining = Math.min(s.rounds, 7 - s.record.steps.length);
    s.checks = s.limit;
    s.grant = { batch: s.t.live?.id, context, basis: { refs: [...s.refs], team: s.team || '' } };
    pinWorkers(s.grant, s.t.live, s.receipt);
    drawLong(s);
    readStage(s);
  } catch (e) {
    longNote(s, e.message, true);
  }
}
function settings(s, box) {
  const model = s.t.bot.model;
  if (!model?.provider || !model?.id) {
    box.append(node('small', '如需模型复盘，请先在 Bots 选择具体模型。'));
    return;
  }
  const card = node('article'),
    team = choices(
      'cycleTeam',
      [['', '不附加团队能力'], ...teamList(s).map((g) => [g.id, g.name])],
      s.team || '',
      (id) => {
        s.team = id;
        showTeam();
      },
    );
  const teamInfo = node('section');
  function showTeam() {
    teamInfo.replaceChildren();
    for (const b of roster(s, team.value))
      teamInfo.append(
        node('small', `${b.name} · ${b.role || '自定义'} · ${b.tools} · ${b.tags.join('、')}`),
      );
  }
  showTeam();
  card.append(node('strong', '下一阶段规划'), field('候选团队', team), teamInfo);
  const picker = node('details'),
    title = node('summary'),
    facts = node('section');
  facts.id = 'cycleFacts';
  const label = () => (title.textContent = `已审核知识 · ${s.refs.length}/3`);
  label();
  picker.append(title, node('small', '可选已发布的 OptChat 摘录。仅发送所选正文，共 600 字节。'), facts);
  for (const f of rows(s.c).filter((x) => x.state === 'active')) {
    const choice = node('label', '', 'pick'),
      input = node('input');
    input.type = 'checkbox';
    input.checked = s.refs.includes(f.rev);
    input.onchange = () => {
      s.refs = [...s.refs.filter((id) => id !== f.rev), ...(input.checked ? [f.rev] : [])];
      try {
        reviewInputs(s);
        longNote(s, '');
      } catch (e) {
        input.checked = false;
        s.refs = s.refs.filter((id) => id !== f.rev);
        longNote(s, e.message, true);
      }
      label();
    };
    const text = node('span', f.text);
    text.append(node('small', ' · ' + f.origin));
    choice.append(input, text);
    facts.append(choice);
  }
  if (!facts.children.length) facts.append(node('small', '暂无已审核条目。'));
  const limits = node('div', '', 'limits');
  limits.append(
    field(
      '模型复盘',
      choices(
        'cycleRounds',
        [1, 2, 3].filter((n) => n <= 7 - s.record.steps.length).map((n) => [n, `最多 ${n} 轮`]),
        Math.min(s.rounds, 7 - s.record.steps.length),
        (x) => (s.rounds = Number(x)),
      ),
    ),
    field(
      '检查总数',
      choices(
        'cycleChecks',
        [3, 6, 12].map((n) => [n, `${n} 次`]),
        s.limit,
        (x) => (s.limit = Number(x)),
      ),
    ),
  );
  card.append(
    picker,
    limits,
    node('small', `${modelName(model)} · 无工具 · 每阶段最多请求一次原生确认，可能计费。`),
    node(
      'small',
      '立即检查一次，其后约每 15 秒检查。仅发送目标、阶段、上轮摘要、后续计划、公开报告摘录和上方选取内容。交付后等待人工确认入队，离页停止。',
    ),
    button('授权检查与复盘', () => authorize(s), 'primary'),
  );
  box.append(card);
}
function feedback(s, box, state) {
  const { record: r, t } = s,
    card = node('article', '', 'signal ' + (s.error ? 'risk' : state.stamp ? 'delivered' : ''));
  const bar = node('progress');
  bar.max = r.steps.length + (r.roadmap?.length || 0);
  bar.value = r.steps.length - 1 + Number(!s.error && !!state.stamp);
  bar.setAttribute('aria-label', '已交付阶段');
  card.append(
    line(node('strong', `阶段 ${r.steps.length} / ${bar.max}`), node('small', `复盘记录 ${r.calls} 轮`)),
    bar,
    node('h2', r.objective),
    node('p', lastStep(r).text),
    node('strong', s.error || state.label, s.error ? 'error' : ''),
  );
  if (r.steps.length > 1) {
    const past = node('details');
    past.append(node('summary', '历次复盘'));
    for (const [i, step] of r.steps.slice(0, -1).entries())
      past.append(node('p', `#${i + 1} ${step.summary}`));
    card.append(past);
  }
  if (r.roadmap?.length) card.append(node('small', '后续计划 · ' + r.roadmap[0].text));
  box.append(card);
  const b = t.live;
  if (!b || !Array.isArray(b.workers)) return;
  const log = node('article');
  log.append(line(node('strong', '团队反馈'), node('small', s.teamLabel || '按岗位显示')));
  for (const [i, w] of b.workers.slice(0, 8).entries()) {
    if (!textOk(w?.role)) continue;
    const part = node('section', '', 'member');
    part.append(
      line(
        node('strong', `#${i + 1} ${w.role}`),
        node(
          'small',
          `第 ${w.attempt} 次 · ${w.pending ? '待确认' : states[w.state] || '待核对'}`,
          needs(w) ? 'error' : '',
        ),
      ),
    );
    if (Array.isArray(w.deps) && w.deps.length)
      part.append(node('small', '前置 ' + w.deps.map((n) => '#' + n).join('、')));
    const report = w.deliveryReport || w.text;
    if (w.state === 'done' && !w.pending && typeof report === 'string' && report.trim())
      part.append(detail('公开交付摘录', Array.from(report).slice(0, 300).join('')));
    if (needs(w) || w.state === 'cancelled')
      part.append(
        node(
          'small',
          {
            approval: '请在原生会话核对审批。',
            question: '等待负责人答复。',
            blocked: '请先核对前置岗位的交付。',
            failed: '请核对失败记录和重试范围。',
          }[w.state] || '请在原生会话核对，不会自动重派。',
        ),
      );
    log.append(part);
  }
  box.append(log);
}
function draft(s, id, initial) {
  const input = node('textarea');
  input.id = id;
  input.rows = 4;
  input.value = s.draft ?? initial;
  input.oninput = () => {
    s.draft = input.value;
    s.dirty = true;
    reflectBusy();
  };
  return input;
}
function discard(s) {
  s.dirty = false;
  s.draft = undefined;
  s.manual = false;
  drawLong(s);
}
function manualReview(s, box, state) {
  const input = draft(s, 'cycleManual', '');
  box.append(
    field('人工复盘 · 最多 480 字节', input),
    line(
      button('取消编辑', () => discard(s)),
      button(
        '保存人工复盘',
        () =>
          run(s, async () => {
            const advice = parseAdvice({ summary: input.value.trim(), tasks: [] });
            const { b } = await freshStep(s, state.stamp);
            await saveLong(s, {
              ...s.record,
              advice,
              batch: b.id,
              stamp: state.stamp,
              at: Date.now(),
              problem: '',
            });
            discard(s);
            longNote(s, '已记录人工复盘，未调用模型。');
          }),
        'primary',
      ),
    ),
  );
}
async function verifyRoute(s, p) {
  const list = [...builtins, ...(await templates(s.c, s.c.project.replace('bots.v1', 'pipelines.v1')))];
  assertLong(s);
  if (!list.some((v) => v.id === p.id && v.version === p.version && v.definition.description === p.title))
    throw Error('工作流模板已变化，请在 Bot 规划核对。');
}
function confirmAction(title, action) {
  const b = button(title, () => {
    if (b.textContent === title) b.textContent = '确认' + title;
    else action();
  });
  return b;
}
function review(s, box, state) {
  const r = s.record,
    next = r.roadmap?.[0];
  box.append(node('strong', '复盘摘要'), node('p', r.advice.summary, 'info'));
  if (r.intent) {
    box.append(node('small', '下一阶段入队回执待核对，请在 Bot 规划核对原记录。'));
    return;
  }
  if (!s.error && state.stamp && r.basis) {
    const team = teamList(s).find((g) => g.id === r.basis.team);
    box.append(
      node('small', `复盘依据 · ${team?.name || '未选团队'} · 已审核知识 ${r.basis.refs.length} 条`),
    );
    if (team) {
      const members = roster(s, team.id);
      for (const { role } of r.advice.tasks) {
        const names = members.filter((x) => x.role === role || x.name === role).map((x) => x.name);
        box.append(
          node('small', `${role} · ${names.length === 1 ? '可核对 ' + names[0] : '需人工确认分工'}`),
        );
      }
    }
  }
  if (!s.error && state.stamp && r.steps.length < 6) {
    const input = draft(
      s,
      'cycleNext',
      r.advice.tasks.map((t) => t.role + '：' + t.task).join('\n') || next?.text || '',
    );
    if (next)
      box.append(
        node('small', `保留模板 · ${next.route.title} v${next.route.version}`),
        button('采用原计划正文', () => {
          input.value = next.text;
          input.oninput();
        }),
      );
    box.append(
      field('下一阶段 · 核对分工和验收条件', input),
      node('small', '作为一条待办加入原队列。请到 Bot 工作流确认派发，不继承执行权限。'),
      line(
        button('重置编辑', () => discard(s)),
        button('确认加入下一里程碑', () => enqueue(s, input.value.trim()), 'primary'),
      ),
    );
  } else if (r.steps.length === 6)
    box.append(node('small', '已到六阶段上限，请在 Bot 规划核对后结束跟踪。'));
  box.append(
    confirmAction('弃用建议并暂停', () =>
      run(s, async () => {
        stop(s, '');
        await longCheck(s);
        await saveLong(s, { ...r, basis: null, advice: null, stamp: null });
        discard(s);
        longNote(s, '已弃用，请重新核对进度。');
      }),
    ),
  );
}
async function enqueue(s, text) {
  let saved = false;
  await run(s, async () => {
    await appendMilestone(s, text, s.record.roadmap?.[0]?.route);
    saved = true;
    s.t.live = null;
    s.receipt = null;
    s.draft = undefined;
    s.dirty = false;
    s.error = '';
    if (s.grant) {
      delete s.grant.workers;
      delete s.grant.receipt;
      s.grant.basis = { refs: [...s.refs], team: s.team || '' };
      s.grant.context = reviewInputs(s);
    }
  });
  if (saved && onLong(s) && s.grant) {
    if (!s.checks || !s.remaining) stop(s, '已入队，授权结束。');
    else schedule(s, s.grant);
  }
}
function drawLong(s) {
  if (!onLong(s)) return;
  reflectBusy();
  const box = $('cycleActions'),
    left = $('feedback'),
    r = s.record;
  left.replaceChildren();
  box.replaceChildren();
  if (!r || r.closed) {
    left.append(node('p', r ? '跟踪已结束。' : '请在 Bot 规划或工作台开始跟踪长期目标。'));
    return;
  }
  const state = currentStep(s);
  feedback(s, left, state);
  if (s.busy) {
    box.append(node('small', '等待原生确认或模型复盘…'));
    return;
  }
  if (r.advice) review(s, box, state);
  else if (r.flight || r.intent)
    box.append(node('small', '上轮回执未知，请在 Bot 规划中人工核对。不会重发。'));
  else if (!s.error && !state.stop && !s.grant) {
    if (s.manual) manualReview(s, box, state);
    else {
      if (state.stamp)
        box.append(
          button('转为人工复盘', () => {
            s.manual = true;
            drawLong(s);
          }),
        );
      settings(s, box);
    }
  }
  if (s.grant && r.advice) box.append(node('small', '等待确认下一阶段，当前不消耗检查次数。'));
  if (s.grant && !r.advice)
    box.append(node('small', '只检查当前阶段。阻塞、审批、记录变化、预算用完或离页时停止。'));
}
