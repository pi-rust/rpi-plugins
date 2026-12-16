// Compare whole assignments lexicographically. A locally best candidate may
// be the only person allowed to fill another position. At most 8 * 256 states.
function matchRoles(bots, slots, task, owner, load) {
  const candidates = roleScores(bots, slots, task, owner),
    memo = new Map();
  function better(a, b) {
    for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i];
    return false;
  }
  function best(row, mask) {
    if (row === slots.length) return { rank: [0, 0, 0, 0, 0, 0], ids: [] };
    const key = row * 256 + mask;
    if (memo.has(key)) return memo.get(key);
    let win;
    for (let i = 0; i <= bots.length; i++) {
      const bot = bots[i],
        score = bot ? candidates[row][i] : 0;
      if (bot && (mask & (1 << i) || score < 0)) continue;
      const rest = best(row + 1, bot ? mask | (1 << i) : mask),
        stats = bot && load?.byBot.get(bot.key);
      const rank = [
        Number(!!bot),
        Number(score > 0),
        -(stats?.busy || 0),
        -Number(!!stats && (!stats.observed || stats.uncertain)),
        score,
        stats ? stats.delivered + stats.prior : 0,
      ].map((x, j) => x + rest.rank[j]);
      if (!win || better(rank, win.rank)) win = { rank, ids: [bot?.key || '', ...rest.ids] };
    }
    memo.set(key, win);
    return win;
  }
  return { ids: best(0, 0).ids, candidates };
}
