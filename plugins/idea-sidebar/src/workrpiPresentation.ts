// WKWebView may emit window and individual pane blur events while AppKit
// changes the parent view. Never defer explicit saves or the next user edit.
const transferMs=350;
let until=0;
if (typeof window!=='undefined') {
  const end=()=>{until=0;};
  window.addEventListener('workrpi-presentation',()=>{until=performance.now()+transferMs;});
  for (const type of ['keydown','pointerdown','beforeinput']) window.addEventListener(type,end,true);
}
export function movingWorkspace(){return performance.now()<until;}
