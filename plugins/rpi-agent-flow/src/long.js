// Long goals reuse the Bots queue. Only its owner can dispatch a worker.
// A grant exists solely in the selected dashboard view. Never restore it
// from persisted records, including a crash between request and response.
const onLong = (s) => !!s && ctx === s.c && ctx.long === s && ctx.view === 'long' && !ctx.stale;
function leaveLong(c) {
  if (c) c.long = null;
  $('longSource').disabled = false;
  $('longView').hidden = true;
  for (const id of ['longBody', 'longSource', 'longState']) $(id).replaceChildren();
}
function enterLong(c) {
  const field = $('longSource'),
    pick = c.longPick;
  c.longPick = null;
  $('longView').hidden = false;
  field.replaceChildren(...c.scopes.map((t) => new Option(brief(t) + ' · ' + access[t.tools], t.name)));
  if (pick) field.value = pick.name;
  field.onchange = () => selectLong(c);
  selectLong(c, pick?.id);
}
function longNote(s, text, bad = false) {
  if (onLong(s)) {
    $('longState').textContent = text;
    $('longState').className = bad ? 'error' : '';
  }
}
function selectLong(c, id) {
  const t = c.scopes.find((t) => t.name === $('longSource').value);
  $('longBody').replaceChildren();
  $('longState').textContent = '';
  if (!t) {
    $('longState').textContent = '请先在 Bots 创建成员。';
    return;
  }
  const s = (c.long = { c, t, id, key: 'flow.long.v1:' + t.name, remaining: 0 });
  refreshLong(c);
}
async function refreshLong(c) {
  const s = c.long;
  if (!onLong(s) || s.busy || s.loading) return;
  s.loading = true;
  reflectBusy();
  const version = s.version;
  try {
    const r = await readLong(s);
    assertLong(s);
    if (s.busy || version !== s.version) return;
    if (s.record !== undefined && canonical(r) !== canonical(s.record)) {
      s.grant = null;
      s.remaining = 0;
      $('longBody').replaceChildren();
      s.signature = null;
      longNote(s, '记录已更新，已暂停，请核对。', true);
    }
    s.record = r;
    if (r) {
      const state = currentStep(s);
      if (s.grant) {
        const batch = s.t.items.find((i) => i.id === lastStep(r).id)?.batch;
        if (state.stop || (s.grant.batch && s.grant.batch !== batch)) pauseLong(s, '已暂停，需人工处理。');
        else if (batch) s.grant.batch = batch;
      }
      if (!state.stop && s.grant) void advance(s, state);
    }
    drawLong(s);
  } catch (e) {
    if (onLong(s)) {
      s.remaining = 0;
      s.grant = null;
      s.record = undefined;
      s.signature = null;
      $('longBody').replaceChildren();
      longNote(s, e.message, true);
    }
  } finally {
    s.loading = false;
    reflectBusy();
  }
}
async function editLong(s, fn) {
  if (!onLong(s) || s.busy || s.c.handling) return;
  s.busy = true;
  reflectBusy();
  s.c.handling = true;
  longNote(s, '');
  $('longSource').disabled = true;
  try {
    await longCheck(s);
    assertLong(s);
    await fn();
  } catch (e) {
    if (onLong(s)) {
      s.grant = null;
      s.remaining = 0;
      longNote(s, e.message, true);
    }
  } finally {
    s.c.handling = false;
    s.busy = false;
    reflectBusy();
    if (onLong(s)) {
      $('longSource').disabled = false;
      drawLong(s);
    }
  }
}
function recoverLong(s) {
  return editLong(s, async () => {
    const r = s.record,
      items = queueItems(s.c, await get(s.c, s.t.key, null));
    const match = items.find((i) => i.id === r.intent.id);
    if (match && (match.text !== r.intent.text || canonical(match.route) !== canonical(r.intent.route)))
      throw Error('入队记录不符，请人工核对。');
    if (!match) throw Error('未找到原记录。请先核对 Bots 和执行历史，工作台不会重发。');
    await saveLong(s, nextRecord(r, r.intent, items));
    s.t.queueVersion = (s.t.queueVersion || 0) + 1;
    s.t.items = items;
    longNote(s, '已关联原队列记录。');
  });
}
function drawLong(s) {
  if (!onLong(s) || s.record === undefined) return;
  s.c.drawPlan?.(s);
  const { record: r, t } = s,
    body = $('longBody'),
    state = r ? currentStep(s) : null;
  const signature = canonical([
    r,
    state?.label,
    state?.stamp,
    t.unlinked,
    t.queueError,
    !r ? t.items : null,
    s.remaining,
    !!s.grant,
    !!s.busy,
  ]);
  if (s.signature === signature) return;
  s.signature = signature;
  const draft = body.querySelector('textarea'),
    keep = draft?.value,
    focus = draft === document.activeElement;
  const cursor = draft?.selectionStart;
  const selected = $('firstStep')?.value || s.id;
  const budget = $('longBudget')?.value;
  body.replaceChildren();
  function field(id, placeholder, initial = '') {
    const input = node('textarea');
    input.id = id;
    input.rows = 3;
    input.placeholder = placeholder;
    input.setAttribute('aria-label', placeholder);
    input.value = draft?.id === id ? keep : initial;
    return input;
  }
  function action(title, fn, style = '') {
    const b = button(title, () => editLong(s, fn), style);
    b.disabled = !!s.busy;
    return b;
  }
  if (!r) {
    const options = t.items.filter((i) => !i.ticket && !i.move && !i.take);
    if (!options.length) {
      body.append(
        node('p', t.queueError ? '队列读取失败。' : '请在「目标」新增待办，或选择另一个对话。'),
        button('查看目标', () => setView(s.c, 'goals')),
      );
      return;
    }
    const pick = node('select');
    pick.id = 'firstStep';
    pick.setAttribute('aria-label', '首个里程碑');
    pick.replaceChildren(
      ...options.map((i) => new Option((i.batch ? '已派发 · ' : '待办 · ') + i.text, i.id)),
    );
    if (options.some((i) => i.id === selected)) pick.value = selected;
    const input = field('objective', '最终要实现什么？如何验收？');
    body.append(
      node('strong', '长期目标'),
      input,
      node('small', '选择已有队列记录作为首个里程碑。仅保存跟踪关系，不启动模型。'),
      pick,
      action(
        '开始跟踪',
        async () => {
          const objective = input.value.trim(),
            item = options.find((i) => i.id === pick.value);
          if (!textOk(objective) || bytes(objective) > 600) throw Error('请输入 1–600 字节的长期目标。');
          const items = queueItems(s.c, await get(s.c, t.key, null));
          if (!items.some((i) => canonical(item) === canonical(i)))
            throw Error('队列记录已变化，请重新选择。');
          await saveLong(s, {
            project: s.c.project,
            source: t.name,
            objective,
            steps: [{ id: item.id, text: item.text }],
            calls: 0,
          });
        },
        'primary',
      ),
    );
  } else {
    const step = lastStep(r),
      card = node('article'),
      n = r.steps.length;
    card.append(line(node('strong', r.objective), node('small', `复盘记录 ${r.calls} 轮`)));
    for (const [index, prior] of r.steps.slice(0, -1).entries())
      card.append(
        detail(
          `✓ 里程碑 ${index + 1} · ${prior.text}`,
          `${prior.summary}\n批次 ${prior.batch} · ${formatTime(prior.at)}`,
        ),
      );
    const now = node('section', '', 'milestone');
    now.append(
      node('strong', `里程碑 ${n} · ${step.text}`),
      node('small', state.label, state.stop && !r.closed ? 'error' : ''),
    );
    if (r.batch) now.append(node('small', `批次 ${r.batch} · ${formatTime(r.at)}`));
    if (!r.closed)
      now.append(
        line(
          chatButton(s.c, t),
          button('查看进度', () => setView(s.c, 'work'), 'plain'),
        ),
      );
    if (r.advice && s.grant)
      card.append(
        line(
          node('small', `自动复盘剩余 ${s.remaining} 轮`, 'budget'),
          button('暂停自动复盘', () => pauseLong(s, '已暂停。')),
        ),
      );
    if (r.advice && !r.closed && !s.grant)
      card.append(node('small', '自动复盘已暂停 · 下一阶段可重新授权'));
    card.append(now);
    if(!r.closed)card.append(node('small','结合团队能力和已审核知识，请到「项目知识 → 团队复盘」。'));
    body.append(card);
    if (r.advice) {
      const review = node('article');
      review.append(node('strong', '复盘摘要'), node('p', r.advice.summary, 'info'));
      if (!r.closed && state.stamp && n < 6) {
        const input = field(
          'nextStep',
          '核对角色与任务，最多 900 字节',
          r.advice.tasks.map((x) => x.role + '：' + x.task).join('\n'),
        );
        const route = s.c.pickRoute?.(s, review, input);
        review.append(
          node('strong', '建议分工'),
          input,
          node('small', '作为一条待办加入原队列，派发前请核对权限。'),
          action('确认加入下一里程碑', () => appendMilestone(s, input.value.trim(), route?.()), 'primary'),
        );
      }
      if (!s.c.drawPlan && r.roadmap?.length)
        review.append(
          node('small', '已规划后续阶段。此处确认会替换下一阶段且不绑定模板，建议在 Bot 规划中核对。'),
        );
      if (n === 6) review.append(node('small', '已到 6 个里程碑上限。请核对结果后结束跟踪。'));
      body.append(review);
    }
    if (r.intent) {
      body.append(
        detail('待核对的里程碑', r.intent.text),
        button('核对原入队记录', () => recoverLong(s)),
      );
    } else if (!r.closed && !r.advice) {
      const panel = node('article');
      panel.append(
        line(
          node('strong', '自动复盘'),
          node('small', s.grant ? `剩余 ${s.remaining} 轮` : '已暂停', s.grant ? 'on' : ''),
        ),
      );
      if (r.flight || r.problem)
        panel.append(node('small', r.problem || '上次复盘回执未知，请核对后再授权。', 'error'));
      if (!t.bot.model) panel.append(node('p', '请先在 Bots 选择具体模型。'));
      else {
        panel.append(node('small', `${t.bot.model.provider} / ${t.bot.model.id} · 无工具`));
        if (s.grant) {
          panel.append(
            node('p', s.busy ? '等待原生确认或复盘结果…' : '全部交付后请求复盘。'),
            button('暂停自动复盘', () => pauseLong(s, '已暂停，不再采纳未返回的回复。')),
          );
        } else if (!state.stop && !s.busy) {
          const rounds = node('select');
          rounds.id = 'longBudget';
          rounds.setAttribute('aria-label', '复盘轮次');
          for (let i = 1; i <= Math.min(3, 7 - n); i++)
            rounds.append(new Option(`最多 ${i} 轮`, String(i)));
          if (budget && Number(budget) <= rounds.length) rounds.value = budget;
          panel.append(
            node(
              'p',
              '每个里程碑全部交付后，请求一次原生确认，发送长期目标、本阶段目标、下一阶段计划（如有）和公开报告摘录。每轮消耗一次预算，异常暂停，建议需手动确认。',
            ),
            rounds,
            button(
              r.flight ? '已核对，重新授权' : '授权自动复盘',
              () => {
                if (!onLong(s) || s.busy || s.grant) return;
                const count = Number(rounds.value);
                if (![1, 2, 3].includes(count)) return;
                const authorize = () => {
                  s.remaining = count;
                  s.grant = { batch: t.items.find((i) => i.id === step.id)?.batch };
                  longNote(s, '');
                  drawLong(s);
                  if (!s.loading) void refreshLong(s.c);
                };
                if (r.flight)
                  editLong(s, async () => {
                    await saveLong(s, { ...r, flight: null, problem: '' });
                  }).then(() => {
                    if (onLong(s) && !s.record.flight) authorize();
                  });
                else authorize();
              },
              'primary',
            ),
          );
        }
      }
      body.append(panel);
    }

    if (!s.busy) {
      const manage = detail('人工接管与结束', '结束后保留里程碑记录，原队列、会话和执行均不受影响。');
      if (r.intent && !r.closed)
        manage.append(
          action('已核对未入队，撤销本次申请', async () => {
            const items = queueItems(s.c, await get(s.c, t.key, null));
            if (items.some((i) => i.id === r.intent.id || i.text === r.intent.text))
              throw Error('队列已有此项，请核对原入队记录。');
            await saveLong(s, { ...r, intent: null });
          }),
        );
      if (r.advice && !r.intent && !r.closed && state.stop)
        manage.append(
          action('丢弃失效建议并暂停', async () => {
            s.remaining = 0;
            s.grant = null;
            await saveLong(s, { ...r, stamp: null, advice: null, basis:null });
          }),
        );
      if (!r.closed && !r.intent)
        manage.append(
          action('结束跟踪', async () => {
            s.remaining = 0;
            s.grant = null;
            await saveLong(s, { ...r, closed: true, intent: null });
          }),
        );
      else if (r.closed) manage.append(action('清除跟踪记录并重新选择', () => saveLong(s, null)));
      body.append(manage);
    }
  }
  const replacement = draft && $(draft.id);
  if (focus && replacement) {
    replacement.focus();
    replacement.setSelectionRange(cursor, cursor);
  }
}
