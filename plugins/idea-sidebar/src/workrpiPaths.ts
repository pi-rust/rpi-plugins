import { useProject } from './platform/project';
import { useWebConnection } from './platform/webBridge';

const bytes = (s: string) => new TextEncoder().encode(s).length;
let initialRoot: string | undefined;
export function root() {
  if (useWebConnection.getState().status !== 'connected') return;
  const current = useProject.getState().project?.root;
  if (!current) return;
  initialRoot ??= current;
  return current === initialRoot ? current : undefined;
}
export function valid(path: unknown): path is string {
  return typeof path === 'string' && bytes(path) <= 4096 && !/[\\:\x00-\x1f\x7f-\x9f\u202a-\u202e\u2066-\u2069]/.test(path) &&
    path.split('/').every(p => p && !/[. ]$/.test(p) && !/^(\.git|\.rpi|\.deploy|\.ssh|\.gnupg|target|node_modules)$|^\.env/i.test(p));
}
export function relative(path?:string | null) {
  const dir = root();
  if (!dir || !path?.startsWith(dir + '/')) return;
  const name = path.slice(dir.length + 1);
  return valid(name) ? name : undefined;
}
