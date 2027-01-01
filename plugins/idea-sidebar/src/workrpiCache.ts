// The budget affects detached CodeMirror views only. Document state, text,
// undo history and live terminal / language processes stay with OpenIDEA.
const normal=8, compact=2, idleMs=30_000;
let limit=normal;
export function viewBudget(){return limit;}
export function toggleBudget(){limit=limit===normal?compact:normal;return limit;}
export function installIdleRelease(doc:Document, release:()=>void) {
  let generation=0;
  let pending:ReturnType<typeof setTimeout> | undefined;
  const cancel=()=>{
    generation++;
    if (pending!==undefined) clearTimeout(pending);
    pending=undefined;
  };
  const sync=()=>{
    cancel();
    if (!doc.hidden) return;
    const expected=generation;
    pending=setTimeout(()=>{
      if (expected!==generation || !doc.hidden) return;
      pending=undefined;
      release();
    },idleMs);
  };
  doc.addEventListener('visibilitychange',sync);
  sync();
  return ()=>{cancel();doc.removeEventListener('visibilitychange',sync);};
}
