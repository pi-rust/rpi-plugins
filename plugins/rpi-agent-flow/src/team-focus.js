// A temporary pointer only. Never persist a message, report, session or permission grant here.
const focusKey = (c) => c.project.replace('bots.v1', 'center.v1');
const revisionOf = (value) => fingerprint(canonical(value));
// Knowledge references can be edited between panels. Workflow re-reads them
// from the queue and validates the revisions again before preview and launch.
const goalRevision = ({ refs, ...item }) => revisionOf(item);
const memberRevision = (bots) =>
  revisionOf(bots.map(({ key, name, tools, chats }) => ({ key, name, tools, chats })));
const recentFocus = (c, p) =>
  p?.project === c.project &&
  Number.isSafeInteger(p.at) &&
  p.at <= Date.now() &&
  Date.now() - p.at < 120000 &&
  idOk(p.id) &&
  typeof p.source === 'string' &&
  /^[a-f0-9]{32}(_[a-f0-9]{32})?:(read|edit|none)$/.test(p.source);
async function focusRecord(c, p) {
  if (!recentFocus(c, p)) throw Error('协作中心定位已过期，请重新选择。');
  const bots = await profiles(c);
  const owner = bots.find((b) =>
    [
      source(b.key, '', b.tools || 'read'),
      ...(b.chats || []).map((t) => source(b.key, t.id, b.tools || 'read')),
    ].includes(p.source),
  );
  if (!owner || memberRevision(bots) !== p.members) throw Error('成员配置已变化，请重新定位。');
  const mail = p.type === 'mail';
  const data = await get(
    c,
    mail ? c.project.replace('bots.v1', 'mail.v1') : 'flow.goals.v1:' + p.source,
    null,
  );
  const found =
    data?.project === c.project && Array.isArray(data.items)
      ? data.items.filter((i) => i?.id === p.id)
      : [];
  const item = found[0];
  if (
    found.length !== 1 ||
    (mail ? revisionOf(item) : goalRevision(item)) !== p.revision ||
    (!mail && (!validItem(item) || item.ticket || item.move))
  )
    throw Error('目标或协作记录已变化，请重新定位。');
  return item;
}
async function fromCenter(c, type, apply) {
  const p = await get(c, focusKey(c), null).catch(() => null);
  check(c);
  if (!recentFocus(c, p) || p.type !== type) return;
  try {
    const item = await focusRecord(c, p);
    const latest = await get(c, focusKey(c), null);
    check(c);
    if (!recentFocus(c, p) || canonical(latest) !== canonical(p)) throw Error('定位已变更，请重新读取。');
    await apply(p, item);
  } catch (e) {
    if (ctx === c) message(e.message, true);
  }
}
