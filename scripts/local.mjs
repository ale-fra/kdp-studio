import { spawn } from 'node:child_process';

const npmCommand = process.platform === 'win32' ? 'npm.cmd' : 'npm';
const children = new Map();
let shuttingDown = false;
let exitCode = 0;
let forceExitTimer;

const localEnvironment = { ...process.env };

// Next.js can fail when this environment inherits the desktop NODE_OPTIONS.
// The worker and web process should receive the same clean local environment.
delete localEnvironment.NODE_OPTIONS;

function finishIfStopped() {
  if (!shuttingDown || children.size > 0) return;
  if (forceExitTimer) clearTimeout(forceExitTimer);
  process.exit(exitCode);
}

function stopChildren() {
  for (const child of children.values()) {
    if (!child.killed) child.kill('SIGTERM');
  }

  forceExitTimer = setTimeout(() => {
    for (const child of children.values()) {
      if (!child.killed) child.kill('SIGKILL');
    }
    process.exit(exitCode || 1);
  }, 5_000);
  forceExitTimer.unref();
}

function shutdown(code) {
  if (shuttingDown) return;
  shuttingDown = true;
  exitCode = code;
  stopChildren();
  finishIfStopped();
}

function startProcess(name, args) {
  const child = spawn(npmCommand, args, {
    cwd: process.cwd(),
    env: localEnvironment,
    stdio: 'inherit',
  });

  children.set(name, child);

  child.once('error', (error) => {
    console.error(`[local] Unable to start ${name}:`, error);
    children.delete(name);
    shutdown(1);
  });

  child.once('exit', (code, signal) => {
    children.delete(name);

    if (!shuttingDown) {
      const reason = signal ? `signal ${signal}` : `exit code ${code ?? 1}`;
      console.error(`[local] ${name} stopped with ${reason}; stopping the other process.`);
      shutdown(typeof code === 'number' && signal === null ? code : 1);
      return;
    }

    finishIfStopped();
  });
}

function main() {
  const webArgs = process.argv.slice(2);

  console.log('[local] Starting web and worker. Press Ctrl+C to stop both.');
  startProcess('web', ['run', 'dev', '--', ...webArgs]);
  startProcess('worker', ['run', 'worker']);
}

process.once('SIGINT', () => shutdown(0));
process.once('SIGTERM', () => shutdown(0));

main();
