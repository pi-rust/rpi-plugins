function publicReports(b) {
  if (!b?.id || b.checking || b.storage_error || !Array.isArray(b.workers)) return [];
  return b.workers.flatMap((w, i) => {
    const text = w.deliveryReport || w.text;
    if (w.state !== 'done' || w.pending || typeof text !== 'string' || !text.trim()) return [];
    return [{ origin: `Worker #${i + 1} · ${w.role} · 第 ${w.attempt} 次 · ${b.id}`, text, index: i }];
  });
}
