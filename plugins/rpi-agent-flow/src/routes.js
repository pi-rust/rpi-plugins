// One set of controls at every width. Updating the snapshot changes counts,
// not the active keyboard target or the navigation scroll position.
const destinations = {
  action: '需处理',
  work: '执行中',
  goals: '目标',
  members: '成员',
  teams: '团队',
  plans: '规划',
  facts: '知识',
  messages: '消息',
};
function foldNav(folded) {
  $('board').classList.toggle('folded', folded);
  $('toggleNav').textContent = folded ? '展开导航' : '收起导航';
  $('toggleNav').setAttribute('aria-expanded', !folded);
}
function openSection(c, section, pendingOnly = false) {
  closeDetail(c, true);
  c.reading = c.facts = undefined;
  c.view = 'center';
  c.back = null;
  c.section = section;
  c.pendingOnly = pendingOnly;
  c.priority = c.lane = '';
  draw(c);
  $('sections').querySelector(`[data-section="${section}"]`).focus({ preventScroll: true });
  window.scrollTo(0, 0);
}
function bindRoutes() {
  for (const [key, text] of Object.entries(destinations)) {
    const b = node('button', text);
    b.dataset.section = key;
    appendTo(b, strongText());
    $('sections').append(b);
  }
  for (const b of $('routes').querySelectorAll('button')) {
    b.onclick = () => {
      const c = ctx,
        { view, section } = b.dataset;
      if (section) return openSection(c, section);
      if (view === 'center' && c.back) return $('backCenter').click();
      if (view === 'center' && c.view === 'center') {
        c.section = 'action';
        clearFilters();
      }
      closeDetail(c, true);
      c.reading = c.facts = undefined;
      c.view = view;
      c.pendingOnly = false;
      c.lane = '';
      draw(c);
      b.focus({ preventScroll: true });
      window.scrollTo(0, 0);
    };
  }
}
function routeCounts(counts = {}) {
  for (const b of $('sections').children) b.lastChild.textContent = counts[b.dataset.section] ?? '';
}
function updateRoutes(c) {
  for (const b of $('views').children) pressed(b, b.dataset.view === c.view);
  const center = c.view === 'center';
  $('routes').classList.toggle('home', center);
  if (!center) routeCounts();
  for (const b of $('sections').children) {
    pressed(b, center && b.dataset.section === (c.section || 'action'));
  }
}
function roster(c) {
  $('roster').replaceChildren(
    ...c.bots.map((bot) => {
      const open = memberLink(c, bot.key);
      open.replaceChildren(identity(bot, bot.name, bot.ability?.role));
      return open;
    }),
  );
}
