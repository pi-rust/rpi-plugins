// Keep the editor separate from refreshed lists. A destination identifies a
// specific member, conversation and tool scope. Never move a goal across queues.
function editable(c, t, i) {
  return (
    !c.error &&
    !t.errors.length &&
    Object.keys(i).every((k) => ['id', 'text', 'rank', 'due'].includes(k)) &&
    !t.long?.steps.some((s) => s.id === i.id) &&
    t.long?.intent?.id !== i.id &&
    !c.mail.some((m) => m.goal === i.id || m.to.some((r) => r.id === i.id))
  );
}
function compose(c, owner = '', item) {
  if (!c.ready || c.busy) return;
  const dialog = node('dialog'),
    title = item ? '编辑待办' : '新建任务',
    pick = node('select'),
    input = node('textarea'),
    status = hint(),
    bots = c.bots,
    scopes = c.scopes;
  ariaLabel(dialog, title);
  ariaLabel(pick, '分配给');
  ariaLabel(input, '任务内容');
  input.rows = 4;
  pick.add(new Option('选择成员与对话', ''));
  for (const t of scopes) {
    const same = scopes.filter((s) => label(s) === label(t));
    pick.add(
      new Option(
        label(t) + (same.length > 1 ? ' #' + link(t).slice(0, 6) + '/' + t.topic.slice(0, 6) : ''),
        link(t),
      ),
    );
  }
  pick.value = owner || $('topic').value || '';
  pick.disabled = !!item;
  input.value = item?.text || '';
  const rank = node('select'),
    due = node('input');
  ariaLabel(rank, '优先级');
  ranks.forEach((name) => rank.add(new Option(name + '优先级')));
  rank.selectedIndex = rankOf(item);
  due.type = 'datetime-local';
  ariaLabel(due, '截止时间');
  if (dueOf(item)) due.value = localMinute(item.due);
  const cancel = button('取消', () => dialog.close()),
    save = button(
      item ? '保存' : '加入待办',
      async () => {
        const t = scopes.find((t) => link(t) === pick.value),
          text = input.value.trim();
        const next = { id: item?.id || randomId(), text };
        if (rank.selectedIndex > 0) next.rank = rank.selectedIndex;
        if (due.value)
          next.due = dueOf(item) && localMinute(item.due) === due.value ? item.due : Date.parse(due.value);
        if (!due.validity.valid || (due.value && (!dueOf(next) || localMinute(next.due) !== due.value)))
          return (status.textContent = '请核对本地截止时间。');
        if (!t || !textOk(text)) return (status.textContent = '请选择对话并填写任务，最多 900 字节。');
        if (!c.ready) {
          refresh(c, true);
          return (status.textContent = '正在重读，请核对后再保存。');
        }
        if (c.scan || c.busy) return (status.textContent = '正在更新，请稍后再试。');
        c.busy = true;
        for (const el of [cancel, rank, due, save, pick, input]) el.disabled = true;
        try {
          const before = await readQueue(c, t),
            items = before?.items || [];
          if (canonical(items) !== canonical(t.items) || canonical(bots) !== canonical(await profiles(c)))
            throw Error('成员或待办已变化，请重新读取。');
          if (items.some((i) => i.id !== item?.id && i.text === text)) throw Error('已有相同待办。');
          if (item) {
            if (
              canonical(await get(c, 'flow.long.v1:' + link(t), null)) !== canonical(t.long || null) ||
              canonical((await ledger(c))?.items || []) !== canonical(c.mail) ||
              !editable(c, t, item)
            )
              throw Error('关联记录已变化，请重新核对。');
          } else if (items.length >= 12) throw Error('待办已满。');

          await commit(
            c,
            queue(t),
            before,
            {
              project: c.project,
              items: item ? items.map((i) => (i.id === item.id ? next : i)) : [...items, next],
            },
            null,
          );
          check(c);
          dialog.close();
          closeDetail(c, true);
          clearFilters();
          c.view = 'center';
          c.section = 'goals';
          c.back = null;
          c.signature = null;
          $('topic').value = link(t);
          message('已保存到 ' + caption(t));
        } catch (e) {
          status.textContent = e.message;
        } finally {
          c.busy = false;
          for (const el of [cancel, rank, due, save, input]) el.disabled = false;
          pick.disabled = !!item;
          refresh(c, true);
        }
      },
      'primary',
    );
  dialog.oncancel = (e) => {
    if (save.disabled) e.preventDefault();
  };
  dialog.onclose = () => {
    dialog.remove();
    if (c === ctx && !timer) refresh(c, true);
  };
  status.setAttribute('role', 'alert');
  appendTo(
    dialog,
    titleText(title),
    pick,
    input,
    rank,
    hint('截止时间 · 本地时间，可留空'),
    due,
    hint('只保存到目标队列，执行需另行确认。'),
    status,
    row(cancel, save),
  );
  $('board').append(dialog);
  dialog.showModal();
  input.focus();
}
function directory(c, view, list, rows, term) {
  const match = (s) => s.toLowerCase().includes(term),
    person = $('person').value,
    group = $('group').value;
  function card(...children) {
    const el = article();
    appendTo(el, ...children);
    appendTo(list, el);
    return el;
  }
  if (view === 'teams')
    for (const [id, g] of c.teams) {
      const ids = [...new Set([g.owner, ...g.members])];
      if (
        (group && group !== id) ||
        (person && !ids.includes(person)) ||
        !match(g.caption + ' ' + ids.map((k) => c.bots.find((b) => b.key === k)?.name).join(' '))
      )
        continue;
      if (($('topic').value || $('goal').value) && !rows.some((x) => x.team === id || x.originTeam === id))
        continue;
      const el = card(
        titleText(g.name),
        memberLink(c, g.owner, '发起 · ' + c.bots.find((b) => b.key === g.owner).name),
      );
      const assigned = rows.filter((x) => x.team === id);
      const outgoing = rows
        .flatMap((x) => (x.originTeam === id ? x.threads || [] : []))
        .filter(({ r }) => !r.done);
      const shared = new Map();
      for (const [otherId, other] of c.teams) {
        if (otherId === id) continue;
        const members = g.members
          .filter((k) => other.members.includes(k))
          .map((k) => c.bots.find((b) => b.key === k)?.name)
          .filter(Boolean);
        if (members.length) shared.set(otherId, { other, members });
      }
      if (shared.size) {
        const paths = block(`共享成员 · ${shared.size} 个相关团队`);
        paths.dataset.fold = 'group:' + id;
        for (const [otherId, { other, members }] of shared) {
          const open = button(other.caption, () => {
            closeDetail(c, true);
            clearFilters();
            $('group').value = otherId;
            draw(c);
          });
          appendTo(paths, row(open, hint(members.join('、'))));
        }
        appendTo(el, paths);
      }
      if (outgoing.length)
        appendTo(
          el,
          button(`查看未完成交接 · ${outgoing.length}`, () => {
            clearFilters();
            $('group').value = id;
            openSection(c, 'messages', true);
          }),
        );
      if (assigned.length) {
        const bar = progress(assigned.flatMap((x) => x.b.workers.slice(0, g.members.length)));
        appendTo(el, hint(`团队分工 · 已交付 ${bar.value}/${bar.max}`), bar);
      }
      for (const key of g.members) {
        const b = c.bots.find((b) => b.key === key);
        if (!b) {
          appendTo(el, hint('成员已移除'));
          continue;
        }
        const open = memberLink(c, key);
        open.replaceChildren(identity(b, b.name, b.ability?.role));
        appendTo(el, row(open, presence(c, key, assigned)));
        appendTo(
          el,
          hint(
            [
              permissions[b.tools || 'read'],
              b.model?.id || '默认模型',
              ...(Array.isArray(b.ability?.tags) ? b.ability.tags : []),
            ].join(' · '),
          ),
        );
        if (!person || person === key)
          for (const x of assigned) {
            const w = x.b.workers[g.members.indexOf(key)];
            appendTo(
              el,
              taskLink(
                c,
                x,
                (w.pending ? '待确认' : workerLabels[w.state] || '未知') + ' · ' + brief(x.title),
              ),
            );
          }
      }
      appendTo(
        el,
        hint('组队、能力矩阵与历史交付见 Bot 工作台 → 团队。'),
        button('查看团队任务', () => {
          closeDetail(c, true);
          $('query').value = '';
          $('group').value = id;
          c.view = 'tasks';
          draw(c);
        }),
      );
    }
  if (view === 'plans')
    for (const t of c.scopes) {
      const r = t.long;
      if (!r) continue;
      const next = Array.isArray(r.roadmap)
        ? r.roadmap.slice(0, 6 - r.steps.length).filter((i) => textOk(i?.text))
        : [];
      if (
        (person && person !== t.key) ||
        ($('topic').value && $('topic').value !== link(t)) ||
        ((group || $('goal').value) && !rows.some((x) => x.goals.has(targetId(t, 'long')))) ||
        !match([caption(t), r.objective, ...[...r.steps, ...next].map((i) => i.text)].join(' '))
      )
        continue;
      const el = card(
        row(titleText(r.objective), hint(r.closed ? '已结束' : '第 ' + r.steps.length + ' 阶段')),
        memberLink(c, t.key, caption(t)),
      );
      for (const [n, i] of [...r.steps, ...next].entries()) {
        const x = n < r.steps.length && c.tasks.find((x) => x.goals.has(targetId(t, i.id)));
        const text = `${n + 1} · ${i.text}`;
        appendTo(
          el,
          x ? taskLink(c, x, text) : paragraph((n < r.steps.length ? '记录 · ' : '计划 · ') + text),
        );
      }
    }
  if (view === 'facts') {
    if (c.facts === undefined) {
      appendTo(list, hint('正在读取项目知识…'));
      loadFacts(c);
      return;
    }
    if (!c.facts) appendTo(list, paragraph('项目知识读取失败。', 'warn'));
    for (const f of c.facts || [])
      if (match([f.kind, f.text, ...f.tags].join(' ')))
        card(row(strongText(f.kind), hint(f.tags.join(' · '))), paragraph(f.text, 'body'), hint(f.origin));
  }
}

// Only a visible knowledge list needs the approved excerpts. Ignore stale reads.
async function loadFacts(c) {
  if (c.reading) return;
  const request = (c.reading = {});
  const facts = await readFacts(c).then(
    (v) => (v?.items || []).filter((f) => f.state === 'active'),
    () => null,
  );
  if (c.reading !== request) return;
  c.reading = null;
  if (
    c === ctx &&
    c.view === 'center' &&
    c.section === 'facts' &&
    canonical(c.facts) !== canonical(facts)
  ) {
    c.facts = facts;
    draw(c);
  }
}
