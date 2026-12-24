async function navigate(c, t, x, index) {
  if (c !== ctx || c.busy || !c.ready) return;
  if (c.scan) return message('正在刷新，请稍后重新选择。');
  const s = current(c, t);
  if (!s) return;
  clearTimeout(timer);
  c.busy = true;
  busy(true);
  message('正在核对来源…');
  try {
    if (canonical(await profiles(c)) !== canonical(c.bots)) throw Error('成员已变化，请重新读取。');
    check(c);
    if (index === undefined) {
      const opened = await call('bot-open', {
        key: link(s).split(':')[0],
        title: `Bot · ${s.name}` + (s.topic ? ' · ' + s.title : ''),
        model: s.model,
        tools: s.tools,
      });
      check(c);
      if (!opened?.opened) throw Error('未确认打开来源对话。');
      message('已打开对话，未写入草稿。');
    } else {
      const b = await call('flow-state', { source: link(s) });
      check(c);
      const before = x.b.workers[index],
        w = b?.workers?.[index];
      if (
        !validBatch(b) ||
        b.id !== x.batch ||
        cleanGoal(b.goal) !== x.b.goal ||
        b.checking ||
        !w?.session ||
        w.role !== before.role ||
        w.session !== before.session ||
        w.state !== before.state ||
        w.attempt !== before.attempt ||
        w.pending
      )
        throw Error('批次或任务已变化，请核对最新进度。');
      const result = await call('flow-open', { source: link(s), id: x.batch, index });
      check(c);
      if (!result?.opened) throw Error('未确认打开 Worker。');
      message('已打开 Worker。审批和答复请在原生会话处理。');
    }
  } catch (e) {
    if (c === ctx) message(e.message, true);
  } finally {
    c.busy = false;
    if (c === ctx) refresh(c, true);
  }
}
function chat(c, t) {
  return button(t.status === '未关联' ? '关联对话' : '打开对话', () => navigate(c, t));
}
function workerDetails(c, x) {
  const b = x.b,
    box = block(`分工与依赖 · ${b.workers.length}`);
  box.dataset.fold = 'workers:' + link(x.t) + ':' + x.batch;
  box.open = ['blocked', 'approval'].includes(x.lane);
  for (const [index, w] of b.workers.entries()) {
    const part = sectionBox('', 'entry');
    const phase = workerLane(w);
    appendTo(
      part,
      row(
        strongText(`#${index + 1} ${w.role}`),
        hint(
          w.pending ? '操作待确认' : workerLabels[w.state] || '状态未知',
          ['approval', 'blocked'].includes(phase) ? 'warn' : '',
        ),
      ),
    );
    if (w.deps.length)
      appendTo(
        part,
        hint(
          '依赖 ' +
            w.deps.map((n) => `#${n} ${workerLabels[b.workers[n - 1].state] || '未知'}`).join(' · '),
        ),
      );
    if (phase === 'blocked' && w.text) appendTo(part, paragraph(w.text, 'body'));
    if (w.state === 'blocked' && !w.text) appendTo(part, hint('请核对前置任务是否已成功交付。', 'warn'));
    if (w.session && !w.pending)
      appendTo(
        part,
        button(
          phase === 'approval' ? '查看审批' : w.state === 'question' ? '前往答复' : '打开 Worker',
          () => navigate(c, x.t, x, index),
        ),
      );
    appendTo(box, part);
  }
  return box;
}
function taskCard(c, x) {
  const card = article();
  appendTo(
    card,
    strongText(x.title),
    hint(caption(x.t) + (x.team ? ' · ' + c.teams.get(x.team).name : '')),
  );
  badge(card, x);
  if (x.originTeam && x.originTeam !== x.team)
    appendTo(card, hint('协作来源 · ' + c.teams.get(x.originTeam).name));
  if (x.batch) appendTo(card, hint('批次 ' + x.batch));
  if (x.b) {
    const ws = x.b.workers,
      bar = progress(ws),
      done = bar.value;
    appendTo(
      card,
      row(
        hint(`已交付 ${done}/${ws.length}`),
        hint(ws.some((w) => w.state === 'question') ? '等待答复' : ''),
      ),
      bar,
    );
  }
  for (const note of x.notes) appendTo(card, hint(note));
  if (x.b) appendTo(card, workerDetails(c, x));
  appendTo(card, taskLink(c, x));
  if (x.mail) appendTo(card, hint('请在 Bot 收件箱核对协作。'));
  const sourceScope = current(c, x.t);
  if (sourceScope) appendTo(card, chat(c, sourceScope));
  if (x.item && !x.item.ticket && !x.item.move)
    appendTo(
      card,
      button('定位此目标', () => locateTask(c, x.t, x.item)),
    );
  return card;
}
function timeline(c, visible) {
  const root = sectionBox(),
    dated = c.events.filter((e) => visible(e.x, e.what + ' ' + e.body));
  appendTo(root, hint(`按记录时间倒序 · ${dated.length} 条。批次更新为最近保存的快照。`));
  for (const e of dated) {
    const card = article('', 'event');
    appendTo(
      card,
      row(strongText(e.what), hint(clock(e.at))),
      hint(caption(e.x.t) + ' · ' + brief(e.x.title)),
      paragraph(e.body, 'body'),
    );
    if (e.x.batch) appendTo(card, hint('批次 ' + e.x.batch));
    appendTo(root, card);
  }
  const relative = c.tasks.filter((x) => x.b && visible(x));
  if (relative.length) appendTo(root, titleText('批次内执行顺序'), hint('相对本批次启动时间，单独列出。'));
  for (const x of relative) {
    const list = block(caption(x.t) + ' · ' + brief(x.title));
    list.dataset.fold = 'order:' + link(x.t) + ':' + x.batch;
    const entries = (x.b.inbox || []).filter(
      (e) => Number.isSafeInteger(e?.ms) && e.ms >= 0 && typeof e.kind === 'string',
    );
    const items = entries.length
      ? entries
      : x.b.workers.flatMap((w, index) =>
          [
            { ms: w.start, index, kind: '开始执行' },
            { ms: w.end, index, kind: workerLabels[w.state] },
          ].filter((e) => Number.isSafeInteger(e.ms) && e.ms >= 0),
        );
    for (const e of items.sort((a, b) => a.ms - b.ms)) {
      const w = x.b.workers[e.index];
      appendTo(
        list,
        row(
          hint(`+${(e.ms / 1000).toFixed(2)} 秒`),
          spanText((w ? `#${e.index + 1} ${w.role} · ` : '') + e.kind),
        ),
      );
    }
    appendTo(list, chat(c, x.t));
    appendTo(root, list);
  }
  if (!dated.length && !relative.length) appendTo(root, paragraph('暂无匹配的带时间记录。'));
  return root;
}
function workload(c, rows) {
  const root = sectionBox();
  appendTo(root, hint('来源任务按对话统计。仅按已核实的团队名单归属 Worker，自由分工和额外复核者单列。'));
  const counts = new Map();
  function bucket(key) {
    if (!counts.has(key))
      counts.set(key, { owned: 0, active: 0, waiting: 0, help: 0, done: 0, unknown: 0 });
    return counts.get(key);
  }
  const group = c.teams.get($('group').value);
  for (const bot of c.bots)
    if (
      (!group || group.owner === bot.key || group.members.includes(bot.key)) &&
      (!$('person').value || $('person').value === bot.key)
    )
      bucket(bot.key);
  for (const x of rows) {
    bucket(x.t.key).owned++;
    if (x.b && (!group || x.team === $('group').value))
      for (const [i, w] of x.b.workers.entries()) {
        const id = c.teams.get(x.team)?.members[i] || '',
          lane = workerLane(w);
        const col = {
          approval: 'help',
          blocked: 'help',
          active: 'active',
          todo: 'waiting',
          done: 'done',
          unknown: 'unknown',
        }[lane];
        bucket(id)[col]++;
      }
  }
  for (const [id, n] of counts) {
    const b = c.bots.find((b) => b.key === id),
      name = b?.name || (id ? '原成员已移除' : '未归属 Worker');
    if ($('person').value && id !== $('person').value) continue;
    const card = article();
    appendTo(
      card,
      row(strongText(name), hint(`来源任务 ${n.owned}`)),
      paragraph(
        `执行 ${n.active} · 等待 ${n.waiting} · 需处理 ${n.help} · 交付 ${n.done} · 待核对 ${n.unknown}`,
        'body',
      ),
    );
    if (b) {
      const missing = c.scopes.filter((t) => t.key === id && !t.live && t.status !== '暂无批次').length;
      if (missing) appendTo(card, hint(`${missing} 个来源对话进度未知`, 'warn'));
    }
    const total = n.active + n.waiting + n.help + n.done + n.unknown;
    if (total) {
      const bar = node('progress');
      bar.max = total;
      bar.value = n.done;
      ariaLabel(bar, 'Worker 交付进度');
      appendTo(card, bar);
    }
    if (b)
      appendTo(
        card,
        memberLink(c, id),
        button('查看相关任务', () => {
          $('person').value = id;
          c.view = 'tasks';
          draw(c);
        }),
      );
    appendTo(root, card);
  }
  return root;
}
