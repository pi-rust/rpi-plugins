'use strict';
// OpenIDEA starts language services in separate process groups. A CPU-bound
// language server may not service its own timers while indexing a project.
const {isMainThread, Worker, workerData} = require('node:worker_threads');
if (isMainThread) {
  const parent = process.ppid;
  const stop = () => process.exit(0);
  if (parent === 1) stop();
  if (process.connected) process.once('disconnect', stop);
  const watcher = new Worker(__filename, {execArgv: [], workerData: {workspaceParent: parent}});
  watcher.once('error', stop);
  watcher.once('exit', stop);
  watcher.unref();
  // tsserver may otherwise launch a typings installer even offline.
  if (process.argv[1]?.endsWith('/tsserver.js') && !process.argv.includes('--disableAutomaticTypingAcquisition')) {
    process.argv.push('--disableAutomaticTypingAcquisition');
  }
} else if (Number.isSafeInteger(workerData?.workspaceParent)) {
  // Signal only our own process, never a PID supplied by the project.
  const check = () => {
    if (process.ppid !== workerData.workspaceParent) process.kill(process.pid, 'SIGKILL');
  };
  check();
  setInterval(check, 500);
}
