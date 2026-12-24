// Only curated excerpts enter the project record. No transcript, OptChat
// profile, Worker object or pending model response is mirrored here.
const kinds = ['项目约定', '技术决策', '开发规范', '常见问题'];
const trimText = (v, n) => typeof v === 'string' && textOk(v) && bytes(v) <= n;
const revisionOk = (f) =>
  idOk(f?.rev) &&
  trimText(f.text, 500) &&
  trimText(f.origin, 240) &&
  kinds.includes(f.kind) &&
  Array.isArray(f.tags) &&
  f.tags.length <= 6 &&
  f.tags.every((t) => trimText(t, 36)) &&
  ['active', 'pending', 'expired'].includes(f.state) &&
  Number.isSafeInteger(f.time);
const stamp = () => ({ rev: randomId(), time: Date.now() });
const rows = (c) => c.book?.items || [];
async function book(c) {
  const v = await get(c, c.bookKey || c.key, null);
  if (v === null) return null;
  if (
    v?.project !== c.project ||
    !Array.isArray(v.items) ||
    v.items.length > 20 ||
    !v.items.every((f) => idOk(f?.id) && revisionOk(f) && (!f.previous || revisionOk(f.previous))) ||
    new Set(v.items.map((f) => f.id)).size !== v.items.length ||
    new Set(v.items.map((f) => f.rev)).size !== v.items.length
  )
    throw Error('知识库数据异常，已停止写入。');
  return v;
}
async function syncBook(c) {
  if (canonical(await book(c)) !== canonical(c.book)) throw Error('知识库已变化，请重新读取后核对。');
  check(c);
}
async function writeBook(c, items) {
  const v = { project: c.project, items };
  // Leave a byte per active record for the longer 'expired' status.
  if (
    items.length > 20 ||
    bytes(JSON.stringify(v)) + items.filter((f) => f.state === 'active').length > 15360
  )
    throw Error('每项目最多 20 条，共 15 KiB，请先整理知识库。');
  await commit(c, c.bookKey || c.key, c.book, v, null);
  check(c);
  c.book = v;
}
function fields(text, kind, tags, origin) {
  const list = [
    ...new Set(
      tags
        .trim()
        .split(/[,，\s]+/)
        .filter(Boolean),
    ),
  ];
  const f = { text: text.trim(), kind, tags: list, origin, ...stamp(), state: 'pending' };
  if (!revisionOk(f)) throw Error('正文限 1–500 字节，最多 6 个标签，每个 36 字节。');
  return f;
}
function addCandidate(c, f) {
  if (rows(c).some((x) => x.text === f.text)) throw Error('已有相同条目，请先核对。');
  return writeBook(c, [{ ...f, id: randomId() }, ...rows(c)]);
}
