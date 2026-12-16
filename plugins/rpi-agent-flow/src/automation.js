// A check is local and read-only. Only explicit actions below may stage a plan
// or submit a reviewed excerpt. The host owns dependency release and retries.
const watchNames = { change: 'Git 变更', dirty: '未提交变更', branch: '分支变化', timer: '定时提醒' };
function teamOptions(c, t, tasks, goal) {
  const slots = tasks.map(({ role }) => {
    const name =
      Object.keys(roles).find((k) => k === role) ||
      (/复核|审查|评审/.test(role)
        ? '代码评审'
        : /测试|验收/.test(role)
          ? '测试工程师'
          : /分析|架构/.test(role)
            ? '架构师'
            : /开发|实现|修复/.test(role)
              ? '开发工程师'
              : /汇总|协调/.test(role)
                ? '项目经理'
                : role);
    const tags = new Set([role, ...(roles[name]?.[1]?.split(',') || [])]);
    return { role: name, tags: [...tags], tools: 'none' };
  });
  const options = [];
  for (const group of t.bot.teams || []) {
    if (group.members.length !== tasks.length || new Set(group.members).size !== tasks.length) continue;
    const bots = group.members.map((id) => c.bots.find((b) => b.key === id));
    if (!bots.every((b) => b && validAbility(b.ability))) continue;
    const matrix = roleScores(bots, slots, goal, t.bot);
    const scores = matrix.map((r, i) => r[i]);
    const score = scores.reduce((n, v) => n + v, 0);
    options.push({ group, bots, score, scores, missing: scores.filter((v) => v <= 0).length });
  }
  return options.sort(compareFit);
}
function compareFit(a, b) {
  return (
    a.missing - b.missing ||
    (a.busy || 0) - (b.busy || 0) ||
    (a.unknown || 0) - (b.unknown || 0) ||
    b.score - a.score ||
    (b.history || 0) - (a.history || 0)
  );
}
function bestTeam(c, t, tasks, goal) {
  return teamOptions(c, t, tasks, goal).find((x) => !x.missing);
}
function stopEvents(c, state) {
  clearTimeout(timer);
  c.remaining = 0;
  c.poll = null;
  if (c.reviewing) cancelReview(c);
  $('eventState').textContent = state;
  $('rounds').disabled = $('startEvents').disabled = !!c.candidate;
  $('stopEvents').disabled = true;
  $('suggestions').inert = $('outcome').inert = !!c.candidate;
}
function discard(c) {
  c.candidate = null;
  $('followup').hidden = true;
  $('handoffText').value = '';
  $('recipient').replaceChildren();
  $('excerpt').value = $('provenance').textContent = '';
  $('candidate').hidden = true;
  $('scope').disabled = false;
  stopEvents(c, '已暂停');
}
function clearEvents(c) {
  discard(c);
  $('rounds').value = '1';
  $('eventState').textContent = '未开启';
  for (const id of ['eventInfo', 'suggestions', 'outcome']) $(id).replaceChildren();
}
function eventAction(c, fn) {
  if (c !== ctx || c.tab !== 'events' || c.busy || c.candidate || c.reviewing || c.poll) return;
  stopEvents(c, '已暂停');
  act(c, fn);
}
function proposals(c, t, q, load) {
  const box = $('suggestions');
  box.replaceChildren();
  const list = q?.items || [],
    tickets = list.filter((i) => i.ticket).length;
  if (tickets)
    box.append(node('small', `${tickets} 条回执待核对。请先在 Bots 查看目标队列，勿重复派发。`, 'error'));
  const pending = list.filter((i) => !i.ticket && !i.batch && !i.move);
  const weight = (i) => ([1, 2].includes(i.rank) ? i.rank : 0);
  const now = Date.now(),
    due = (i) => (timeOk(i.due) ? i.due : 9e15);
  pending.sort(
    (a, b) => Number(due(b) <= now) - Number(due(a) <= now) || weight(b) - weight(a) || due(a) - due(b),
  );
  box.append(node('strong', `待办建议 · ${pending.length}`));
  for (const item of pending) {
    const pin = item.route;
    const match =
      pin && [...builtins, ...c.templates].find((v) => v.id === pin.id && v.version === pin.version);
    if (pin && !match) {
      const warning = node('article');
      warning.append(
        node('strong', item.text),
        node('small', '里程碑工作流已更新或移除。请在 Bot 规划重新关联。', 'error'),
      );
      box.append(warning);
      continue;
    }
    const [v, why] = match ? [match, '里程碑指定的工作流'] : recommend(item, c.templates),
      { tasks, title, version } = decode(v);
    const pinned = item.starter && startupTeam(t, item);
    if (item.starter && (!pinned || pinned.members.length !== tasks.length)) {
      box.append(node('strong', item.text), node('small', '首阶段名单或步骤已变化，请核对原团队。', 'error'));
      continue;
    }
    const pick = (o) => pinned ? o.group === pinned : !o.missing;
    const fit = load && byLoad(c, t, tasks, item, load).find(pick);
    const card = node('article');
    const watch = Object.hasOwn(watchNames, item.watch) && timeOk(item.detected);
    card.append(
      row(
        node('small', watch ? '巡检 · ' + watchNames[item.watch] : '队列待办', 'chip'),
        node('small', watch ? formatTime(item.detected) : ''),
      ),
      node('strong', item.text, 'body'),
      node('p', `${title} · v${version} · ${tasks.length} 步`),
      node('small', why),
    );
    if (weight(item) || timeOk(item.due))
      card.append(
        node(
          'small',
          [
            [null, '高优先', '紧急优先'][weight(item)],
            timeOk(item.due) ? (due(item) <= now ? '已逾期 ' : '截止 ') + formatTime(item.due) : '',
          ]
            .filter(Boolean)
            .join(' · '),
        ),
      );
    if (fit) {
      card.append(
        node('strong', fit.group.name + ' · 按保存顺序'),
        node('small', `负责人 ${t.name} · 占用 ${fit.busy} 项 · ${fit.unknown} 人负载未知`),
      );
      fit.bots.forEach((b, i) =>
        card.append(
          row(
            node('span', `${tasks[i].role} → ${b.name}`),
            node(
              'small',
              `${fit.scores[i] ? '能力匹配' : '请核对'} · ${permissions[policies[Math.min(limits(t, b), 1)]]}`,
            ),
          ),
        ),
      );
    } else if (pinned) card.append(node('small', `首阶段 · ${pinned.name} · 负载未知`));
    else card.append(node('small', '没有覆盖全部步骤的团队，暂按角色分工。可在核对页比较团队。'));
    card.append(
      button('载入并核对', () =>
        eventAction(c, async () => {
          if (c.dirty || $('json').value) throw Error('请先保存编排或处理模板 JSON。');
          if (canonical(await templates(c)) !== canonical(c.templates))
            throw Error('模板已变化，请重新读取。');
          await profiles(c);
          const fresh = await readQueue(c, t);
          check(c);
          if (canonical(fresh) !== canonical(q)) throw Error('队列已变化，请重新检查。');
          if (fit) {
            const next = byLoad(c, t, tasks, item, await sampleLoad(c)).find(pick);
            if (!next || loadSignature([next]) !== loadSignature([fit]))
              throw Error('团队负载已变化，请重新检查。');
            await profiles(c);
          }
          selectTemplate(c, v);
          await tab(c, 'execute');
          check(c);
          if (canonical(c.queue) !== canonical(q)) throw Error('队列已变化，请重新检查。');
          queueOptions(c, item.id);
          $('team').value = pinned?.id || fit?.group.id || '';
          assign(c);
          message('已载入建议。请核对工具、成员和计划。');
        }),
      ),
    );
    box.append(card);
  }
}
function brief(text, max) {
  let out = '';
  for (const ch of text.trim()) {
    if (bytes(out + ch) > max - 3) return out + '…';
    out += ch;
  }
  return out;
}
function recovery(w, i, workers) {
  const tip = (category, text) => `#${i + 1} ${labels[w.state] || '待核对'} · ${category} · ${text}`;
  const manual = (text) => tip('需人工处理', text);
  if (w.pending) return tip('等待回执', '先确认操作结果，勿重复提交。');
  if (w.state === 'unknown' || !Object.hasOwn(labels, w.state))
    return manual('状态不明，核对原会话与历史回执，勿重派。');
  if (w.state === 'failed') {
    if (/权限|permission|denied/i.test(w.text))
      return manual('核对工具范围和访问权限，在来源会话确认最小权限。');
    if (/超时|timeout|timed out/i.test(w.text))
      return tip('人工核对后可重试', '检查连接和模型响应，先核对已写入的改动。');
    return manual('核对失败日志与工作树改动，再决定是否重试。');
  }
  if (['approval', 'question'].includes(w.state)) return manual('打开执行记录，核对请求后答复。');
  const upstream = Array.isArray(w.deps)
    ? w.deps
        .filter((n) => Number.isInteger(n) && (workers[n - 1]?.state !== 'done' || workers[n - 1]?.pending))
        .map((n) => '#' + n)
    : [];
  if (upstream.length && ['waiting', 'blocked'].includes(w.state))
    return tip('依赖阻塞', '先核对前置步骤 ' + upstream.join('、') + ' 的交付。');
  return ['cancelled', 'stopped', 'blocked'].includes(w.state)
    ? manual('在来源会话核对中断原因和未提交改动。')
    : '';
}
function outcome(c, t, b, item) {
  const box = $('outcome'),
    workers = b.workers;
  const reports = publicReports(b);
  const complete = workers.every((w) => w.state === 'done' && !w.pending);
  box.append(
    node('strong', complete ? '交付摘要' : '协作进度'),
    node(
      'small',
      `批次 ${b.id} · 已交付 ${workers.filter((w) => w.state === 'done' && !w.pending).length}/${workers.length}`,
    ),
  );
  workers.forEach((w, i) => {
    const tip = recovery(w, i, workers);
    if (tip) box.append(node('p', tip));
  });
  box.append(button('查看执行记录', () => eventAction(c, () => tab(c, 'monitor'))));
  if (!complete) return;
  if (
    typeof b.goal !== 'string' ||
    !(b.goal === item.text || b.goal.startsWith(item.text + '\nBot 职责与已确认的项目约定：')) ||
    workers.some((w) => !Number.isInteger(w.attempt) || !w.role)
  ) {
    box.append(node('p', '目标或尝试记录不一致，请核对来源会话。', 'error'));
    return;
  }
  if (reports.length !== workers.length)
    box.append(
      node(
        'p',
        `缺少交付报告 ${workers
          .filter((w, i) => !reports.some((r) => r.index === i))
          .map((w) => w.role)
          .join('、')}，请在来源会话补齐。`,
        'error',
      ),
    );
  else reviewCard(c, t, b, item, reports);
  if (!reports.length) box.append(node('small', '无可用报告，请核对来源会话。'));
  for (const r of reports) {
    const card = node('article'),
      w = workers[r.index];
    card.append(
      node('strong', `#${r.index + 1} ${w.role}`),
      node('p', brief(r.text, 220), 'body'),
      button('编辑知识候选', () => eventAction(c, () => editFact(c, { t, b, item }, r))),
    );
    box.append(card);
  }
}
async function editFact(c, source, r) {
  c.bookKey = c.project.replace('bots.v1', 'facts.v1');
  c.book = await factsApi.book(c);
  check(c);
  c.candidate = { ...source, r };
  stopEvents(c, '编辑中 · 已暂停');
  $('scope').disabled = true;
  $('category').replaceChildren(...factsApi.kinds.map((k) => new Option(k, k)));
  $('excerpt').value = brief(r.text, 500);
  $('provenance').textContent = r.origin;
  $('candidate').hidden = false;
  $('excerpt').focus();
}
async function submitFact(c) {
  const { r } = c.candidate;
  const f = factsApi.fields($('excerpt').value, $('category').value, '', r.origin);
  await verifyDelivery(c, c.candidate);
  check(c);
  await factsApi.addCandidate(c, f);
  check(c);
  discard(c);
  message('已提交项目知识，等待人工审核。');
}
// Poll independently of the form lock so pause can invalidate a slow reply.
async function inspectEvents(c) {
  if (c !== ctx || c.tab !== 'events' || !c.remaining || c.busy) return;
  const t = currentScope(c),
    token = (c.poll = {}),
    valid = () => c === ctx && c.poll === token;
  c.remaining--;
  $('eventState').textContent = '检查中';
  $('suggestions').inert = $('outcome').inert = true;
  try {
    if (!t) throw Error('请先选择发起对话。');
    await profiles(c);
    if (!valid()) return;
    if (canonical(await templates(c)) !== canonical(c.templates)) throw Error('模板已变化，请重新读取。');
    if (!valid()) return;
    const q = await readQueue(c, t);
    if (!valid()) return;
    let b,
      info = '暂无已关联批次。';
    if (q?.items.some((i) => i.batch)) {
      try {
        b = await call('flow-state', { source: link(t) });
      } catch {
        info = '无法读取批次。请在执行记录关联来源对话并核对。';
      }
    }
    if (!valid()) return;
    const load =
      q?.items.some((i) => !i.batch && !i.ticket) && t.bot.teams?.length
        ? await sampleLoad(c, valid)
        : null;
    if (!valid()) return;
    const linked = q?.items.filter((i) => i.batch && i.batch === b?.id) || [];
    $('outcome').replaceChildren();
    if (
      b &&
      (linked.length !== 1 ||
        b.checking ||
        b.storage_error ||
        !Array.isArray(b.workers) ||
        !b.workers.length ||
        b.workers.length > 8 ||
        b.workers.some((w) => typeof w?.state !== 'string'))
    )
      info = '批次未匹配或状态不确定，请核对执行记录。';
    else if (b) {
      info = '已核对当前批次。';
      outcome(c, t, b, linked[0]);
    }
    proposals(c, t, q, load);
    c.poll = null;
    $('eventInfo').textContent = formatTime(Date.now()) + ' · ' + info;
    $('suggestions').inert = $('outcome').inert = false;
    if (!c.remaining) stopEvents(c, '本次检查已结束');
    else {
      $('eventState').textContent = `还可检查 ${c.remaining} 次`;
      arm(c);
    }
  } catch (e) {
    if (!valid()) return;
    clearEvents(c);
    stopEvents(c, '异常暂停');
    message(e.message, true);
  }
}
$('startEvents').onclick = () => {
  const c = ctx,
    limit = Number($('rounds').value);
  if (c.busy || c.reviewing || c.candidate || c.remaining || ![1, 3, 6].includes(limit)) return;
  message();
  c.remaining = limit;
  $('startEvents').disabled = $('rounds').disabled = true;
  $('stopEvents').disabled = false;
  inspectEvents(c);
};
$('stopEvents').onclick = () => stopEvents(ctx, '已暂停');
$('submitFact').onclick = () => act(ctx, () => submitFact(ctx));
$('discard').onclick = () => discard(ctx);
