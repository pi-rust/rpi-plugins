// Only the public question and attempt identify a handoff. Never trust this
// reference as authority to address a session or to approve a continuation.
function questionRef(batch, index) {
  const w = batch?.workers?.[index];
  if (
    !Number.isInteger(index) ||
    index < 0 ||
    index >= 8 ||
    !w?.session ||
    w.pending ||
    batch.checking ||
    batch.storage_error ||
    batch.automation?.active ||
    batch.room?.thread ||
    !Number.isSafeInteger(w.attempt) ||
    w.attempt < 1 ||
    w.state !== 'question' ||
    typeof w.text !== 'string' ||
    !w.text.trim()
  )
    return null;
  return {
    index,
    attempt: w.attempt,
    rev: fingerprint([batch.id, index, w.attempt, w.role, w.session, w.text]),
  };
}
function matchesQuestion(batch, ref) {
  const actual = questionRef(batch, ref?.index);
  return !!actual && ref.attempt === actual.attempt && ref.rev === actual.rev;
}
function returnRevision(m, r) {
  return fingerprint([
    m.id,
    m.goal,
    m.batch,
    m.text,
    r.id,
    r.answer,
    r.replied,
    ...[m.from, r].map((x) => [x.key, x.topic, x.tools, x.name, x.title]),
  ]);
}
