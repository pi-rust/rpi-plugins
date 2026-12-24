// A non-secret fingerprint for change detection. Keep file names out of
// persisted rules and out of prompts, including on opaque WebKit origins.
function fingerprint(value) {
  let a = 2166136261,
    b = 5381;
  for (const n of new TextEncoder().encode(JSON.stringify(value))) {
    a = Math.imul(a ^ n, 16777619);
    b = Math.imul(b, 33) ^ n;
  }
  return (a >>> 0).toString(16).padStart(8, '0') + (b >>> 0).toString(16).padStart(8, '0');
}
