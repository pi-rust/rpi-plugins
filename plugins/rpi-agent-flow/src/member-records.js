function memberRecords(c, root, bot, scopes) {
  const history = block('来源批次与历史交付');
  history.dataset.fold = 'history:' + bot.key;
  const runs = scopes
    .flatMap((t) => t.history.map((h) => ({ t, h })))
    .sort((a, b) => b.h.updated - a.h.updated);
  appendTo(history, hint('来自该成员的对话，批次进度不代表个人交付或最终验收。'));
  if (!runs.length) appendTo(history, hint('暂无可核对的历史批次'));
  for (const { t, h } of runs.slice(0, 24)) {
    const card = sectionBox('', 'member-run'),
      x = c.tasks.find((x) => x.t === t && x.batch === h.id && x.title === h.goal);
    appendTo(
      card,
      row(strongText(t.title), hint(`${h.done}/${h.total} 已交付`)),
      x ? taskLink(c, x, brief(h.goal)) : paragraph(brief(h.goal)),
      hint(`${h.id} · ${clock(h.updated)}`),
    );
    appendTo(history, card);
  }
  appendTo(root, history);
  const refs = new Map();
  for (const task of c.tasks) {
    if (task.t.key !== bot.key || !Array.isArray(task.item?.refs)) continue;
    for (const rev of task.item.refs.filter(idOk)) {
      if (!refs.has(rev)) refs.set(rev, []);
      refs.get(rev).push(task);
    }
  }
  const facts = sectionBox('', 'entry');
  appendTo(facts, titleText('来源目标关联知识'));
  if (!refs.size) appendTo(facts, hint('暂无关联条目。仅显示目标选取的已审核版本。'));
  else {
    const list = sectionBox();
    const show = button(`核对已选知识 · ${refs.size} 条`, async () => {
      if (c !== ctx || !c.ready || c.scan) return message('请等待工作区更新。');
      show.disabled = true;
      list.replaceChildren(hint('核对版本中…'));
      const valid = () => c === ctx && show.isConnected && c.ready;
      try {
        const book = await readFacts(c);
        if (!valid()) return;
        const checked = new Map();
        for (const tasks of refs.values())
          for (const x of tasks)
            if (!checked.has(x.t)) {
              checked.set(x.t, await readQueue(c, x.t));
              if (!valid()) return;
            }
        if (
          canonical(await profiles(c)) !== canonical(c.bots) ||
          canonical(await readFacts(c)) !== canonical(book)
        )
          throw Error();
        if (!valid()) return;
        c.memberFacts = async () => {
          if (!valid()) {
            c.memberFacts = null;
            return;
          }
          const updated = await readFacts(c).catch(() => undefined);
          if (valid() && canonical(updated) !== canonical(book)) {
            list.replaceChildren(hint('知识已变化，请重新核对。', 'warn'));
            c.memberFacts = null;
          }
        };
        list.replaceChildren();
        for (const [rev, tasks] of refs) {
          const f = book?.items.find((f) => f.rev === rev && f.state === 'active');
          const links = tasks.filter((x) =>
            checked.get(x.t)?.items.some((i) => canonical(i) === canonical(x.item)),
          );
          if (!f || !links.length) {
            appendTo(list, hint('知识已失效或目标已变化，请重新核对。', 'warn'));
            continue;
          }
          appendTo(
            list,
            strongText(f.kind),
            paragraph(f.text, 'body'),
            ...links.map((x) => taskLink(c, x, brief(x.title))),
          );
        }
      } catch {
        if (valid()) list.replaceChildren(hint('读取失败或记录已变化，请重新读取。', 'warn'));
      } finally {
        if (valid()) show.disabled = false;
      }
    });
    appendTo(facts, show, list);
  }
  appendTo(root, facts);
}
