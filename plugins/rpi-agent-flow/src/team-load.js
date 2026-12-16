// Shared by the workflow and dashboard. Only keep verified state and batch IDs.
async function sampleLoad(c, valid = () => true) {
  const evidence = [];
  const byBot = new Map(
    c.bots.map((b) => [b.key, { busy: 0, delivered: 0, prior: 0, observed: 0, uncertain: false }]),
  );
  let sources = 0,
    linked = 0,
    unknown = 0,
    cursor = 0;
  async function read() {
    while (valid() && cursor < c.scopes.length) {
      const scope = c.scopes[cursor++],
        source = link(scope);
      check(c);
      let uncertain = c.bots.map((b) => b.key);
      let counted = false,
        revision;
      function markUnknown() {
        evidence.push({ source, unknown: true, revision });
        if (!counted) sources++;
        unknown++;
        for (const id of uncertain) if (byBot.has(id)) byBot.get(id).uncertain = true;
      }
      try {
        const saved = await get(c, 'flow.team.v1:' + source, null);
        if (!valid()) return;
        if (!saved) continue;
        revision = fingerprint(canonical(saved));
        sources++;
        counted = true;
        if (Array.isArray(saved.members) && saved.members.length) uncertain = saved.members;
        const g = scope.bot.teams?.find((v) => v.id === saved.team);
        if (
          !g ||
          !idOk(g.id) ||
          !Array.isArray(g.members) ||
          g.members.length < 2 ||
          g.members.length > 8 ||
          !batchOk(saved.batch) ||
          canonical(g.members) !== canonical(saved.members) ||
          new Set(g.members).size !== g.members.length ||
          g.members.some((k) => !byBot.has(k))
        ) {
          markUnknown();
          continue;
        }
        const live = await call('flow-state', { source });
        check(c);
        if (!valid()) return;
        async function verifyReceipt() {
          if (canonical(await get(c, 'flow.team.v1:' + source, null)) !== canonical(saved))
            throw Error('团队回执已更新。');
        }
        if (live?.id === saved.batch) {
          const workers = live.workers;
          if (
            live.checking ||
            live.storage_error ||
            !Array.isArray(workers) ||
            workers.length < g.members.length ||
            workers.length > 8 ||
            g.members.some(
              (id, i) =>
                workers[i]?.role !== c.bots.find((b) => b.key === id).name ||
                !Object.hasOwn(labels, workers[i].state) ||
                workers[i].state === 'unknown',
            )
          ) {
            markUnknown();
            continue;
          }
          await verifyReceipt();
          g.members.forEach((id, i) => {
            const w = workers[i],
              stats = byBot.get(id);
            stats.observed++;
            if (
              w.pending ||
              ['running', 'preparing', 'waiting', 'reconnecting', 'approval', 'question'].includes(w.state)
            )
              stats.busy++;
            else if (w.state === 'done') stats.delivered++;
          });
          evidence.push({
            source,
            team: g.id,
            batch: saved.batch,
            workers: workers
              .slice(0, g.members.length)
              .map((w) => ({ state: w.state, attempt: w.attempt, pending: !!w.pending })),
          });
          linked++;
        } else {
          const history = await call('flow-state', { source, history: true });
          check(c);
          const match =
            Array.isArray(history) && history.length <= 24 && history.filter((h) => h?.id === saved.batch);
          if (
            !match ||
            match.length !== 1 ||
            match[0].total !== g.members.length ||
            match[0].done !== match[0].total ||
            (match[0].waiting !== undefined && match[0].waiting !== 0)
          ) {
            markUnknown();
            continue;
          }
          await verifyReceipt();
          evidence.push({ source, team: g.id, batch: saved.batch, prior: true, updated: match[0].updated });
          // A complete archived team batch is evidence of participation only.
          for (const id of g.members) {
            byBot.get(id).prior++;
            byBot.get(id).uncertain = true;
          }
          linked++;
        }
      } catch {
        check(c);
        markUnknown();
      }
    }
  }
  await Promise.all([read(), read(), read()]);
  evidence.sort((a, b) => (a.source < b.source ? -1 : a.source > b.source ? 1 : 0));
  return { byBot, sources, linked, unknown, evidence };
}
