/* eslint-disable @typescript-eslint/no-require-imports -- Standalone production verification. */
const { readFileSync, realpathSync } = require('node:fs');
const { execFileSync } = require('node:child_process');
const { setTimeout: delay } = require('node:timers/promises');
const { loadProductionEnv } = require('./production-env.cjs');

async function main() {
  const expected = loadProductionEnv(process.argv[2]);
  const apps = JSON.parse(execFileSync('pm2', ['jlist'], { encoding: 'utf8' }));
  const verifiedApps = [];
  for (const name of ['kdp-web', 'kdp-worker']) {
    const app = apps.find((entry) => entry.name === name);
    if (!app?.pid || app.pm2_env.status !== 'online') throw new Error(`${name} is not online.`);
    const actual = Object.fromEntries(readFileSync(`/proc/${app.pid}/environ`, 'utf8')
      .split('\0').filter((entry) => entry.includes('='))
      .map((entry) => [entry.slice(0, entry.indexOf('=')), entry.slice(entry.indexOf('=') + 1)]));
    for (const [key, value] of Object.entries(expected)) {
      if (actual[key] !== value) throw new Error(`${name} has a stale production variable: ${key}`);
    }
    if (realpathSync(`/proc/${app.pid}/cwd`) !== realpathSync('/opt/kdp-image-variant-studio/current')) {
      throw new Error(`${name} is running a different release.`);
    }
    verifiedApps.push({ name, pid: app.pid, restarts: app.pm2_env.restart_time });
    console.log(`${name}: release and ${Object.keys(expected).length} environment values verified.`);
  }

  let healthy = false;
  for (let attempt = 0; attempt < 20; attempt++) {
    try {
      const response = await fetch('http://127.0.0.1:3010/api/health', { signal: AbortSignal.timeout(3000) });
      const health = await response.json();
      if (response.ok && health.ok && health.databaseName === 'kdp_image_studio' && health.svgConfiguration === 'ok') {
        healthy = true;
        break;
      }
    } catch { /* Next.js may still be starting. */ }
    await delay(1000);
  }
  if (!healthy) throw new Error('Production health did not confirm the dedicated database and valid SVG configuration.');
  await delay(5000);
  const currentApps = JSON.parse(execFileSync('pm2', ['jlist'], { encoding: 'utf8' }));
  for (const previous of verifiedApps) {
    const current = currentApps.find((entry) => entry.name === previous.name);
    if (current?.pm2_env.status !== 'online' || current.pid !== previous.pid || current.pm2_env.restart_time !== previous.restarts) {
      throw new Error(`${previous.name} restarted during production verification.`);
    }
  }
  console.log('Live database connection, SVG configuration and storage verified.');
}

main().catch((error) => { console.error(error.message); process.exitCode = 1; });
