// Portable batches live inside the original queue receipt. A single storage
// commit updates the batch and its goal. Never infer a desktop session ID.
async function portableState(c, source, view) {
  const q = await get(c, 'flow.goals.v1:' + source, null);
  if (q && (q.project !== c.project || !Array.isArray(q.items) || q.items.length > 12))
    throw Error('队列归属异常');
  const items = (q?.items || []).filter((i) => i.workflow?.run)
    .sort((a, b) => b.workflow.time - a.workflow.time);
  if (new Set(items.map((i) => i.batch)).size !== items.length) throw Error('批次编号重复');
  for (const item of items) {
    const { workers, owner } = item.workflow.run;
    if (!validItem(item) || !idOk(item.batch) || owner !== fingerprint([source, item.id, item.batch, item.text]) ||
        !Array.isArray(workers) || !workers.length || workers.length > 8 ||
        workers.some((w, i) => !textOk(w?.role) || !['done','waiting','unknown','cancelled'].includes(w.state) ||
          (w.state === 'done' && !textOk(w.text)) || !Array.isArray(w.deps) || w.deps.some((d) => !Number.isInteger(d) || d < 1 || d > i || (w.state === 'done' && workers[d - 1].state !== 'done'))))
      throw Error('批次归属或依赖异常');
  }
  if (view === 'history') return items.map(({ batch, text, workflow: { run } }) => ({
    id: batch, goal: text, updated: run.updated, total: run.workers.length,
    done: run.workers.filter((w) => w.state === 'done').length,
    waiting: run.workers.filter((w) => w.state === 'waiting').length,
  }));
  if (!items.length) return null;
  const { batch, text, workflow: { run } } = items[0];
  if (view === 'team') return run.team ? { batch, team: run.team, members: run.members } : null;
  return { id: batch, goal: text, workers: run.workers.map(({ role, deps, state, attempt, text, start, end }) =>
    ({ role, deps, state, attempt, text, start, end })) };
}
