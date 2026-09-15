/* eslint-disable @typescript-eslint/no-require-imports -- Test the CommonJS PM2 entrypoint. */
const assert = require('node:assert/strict');
const test = require('node:test');
const { mkdtempSync, writeFileSync, rmSync, existsSync } = require('node:fs');
const { tmpdir } = require('node:os');
const { join, resolve } = require('node:path');
const { spawnSync } = require('node:child_process');
const { loadProductionEnv } = require('./production-env.cjs');

const database = 'postgresql://studio:fixture@localhost/kdp_image_studio?schema=kdp_image_studio';
const configuration = `DATABASE_URL='${database}'\nAI_PROVIDER=openai_oauth_bridge\nOPENAI_OAUTH_IMAGE_MODEL=gpt-image-2.5-flare\nSVG_TRACE_OPTIONS_JSON='{"threshold":128,"turdsize":2}'\n`;

function fixture(t, contents = configuration) {
  const directory = mkdtempSync(join(tmpdir(), 'kdp-production-env-'));
  t.after(() => rmSync(directory, { recursive: true, force: true }));
  const file = join(directory, '.env.production');
  writeFileSync(file, contents, { mode: 0o600 });
  return { file, directory };
}

test('PM2 receives the file values for both processes despite stale inherited values', (t) => {
  const { file } = fixture(t);
  const result = spawnSync(process.execPath, ['-e', 'console.log(JSON.stringify(require("./ecosystem.config.cjs").apps))'], {
    cwd: resolve(__dirname, '..'),
    env: { ...process.env, NODE_OPTIONS: '', KDP_ENV_FILE: file, DATABASE_URL: 'legacy-database', SVG_TRACE_OPTIONS_JSON: '{threshold:128}' },
    encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  const apps = JSON.parse(result.stdout);
  assert.deepEqual(apps.map((app) => app.name), ['kdp-web', 'kdp-worker']);
  for (const app of apps) {
    assert.equal(app.env.DATABASE_URL, database);
    assert.deepEqual(JSON.parse(app.env.SVG_TRACE_OPTIONS_JSON), { threshold: 128, turdsize: 2 });
    assert.equal(app.env.OPENAI_OAUTH_IMAGE_MODEL, 'gpt-image-2.5-flare');
    assert.equal(app.env.NODE_OPTIONS, '');
  }
});

test('removed optional settings explicitly clear cached PM2 values', (t) => {
  const { file } = fixture(t, configuration.replace(/^SVG_TRACE_OPTIONS_JSON=.*\n/m, ''));
  const env = loadProductionEnv(file);
  assert.equal(env.SVG_TRACE_OPTIONS_JSON, '');
  assert.equal(env.OPENAI_OAUTH_BASE_URL, '');
  assert.equal(env.WORKER_ID, 'kdp-worker-1');
});

test('rejects the legacy database, the wrong schema and a missing explicit model', (t) => {
  for (const contents of [
    configuration.replace('/kdp_image_studio?', '/yesyoucutter_automation?'),
    configuration.replace('schema=kdp_image_studio', 'schema=public'),
    configuration.replace(/^OPENAI_OAUTH_IMAGE_MODEL=.*\n/m, ''),
  ]) {
    const { file } = fixture(t, contents);
    assert.throws(() => loadProductionEnv(file), /dedicated kdp_image_studio|explicitly configure/);
  }
});

test('rejects malformed JSON and non-object JSON before starting a command', (t) => {
  for (const raw of ['{threshold:128}', 'null', '[]']) {
    const { file, directory } = fixture(t, configuration.replace('{"threshold":128,"turdsize":2}', raw));
    const marker = join(directory, 'command-started');
    const result = spawnSync(process.execPath, [join(__dirname, 'production-env.cjs'), file,
      process.execPath, '-e', 'require("node:fs").writeFileSync(process.argv[1], "started")', marker], {
      env: { ...process.env, NODE_OPTIONS: '' }, encoding: 'utf8',
    });
    assert.equal(result.status, 1);
    assert.match(result.stderr, /SVG_TRACE_OPTIONS_JSON must contain/);
    assert.equal(result.stderr.includes('fixture'), false, 'errors must not print credentials');
    assert.equal(existsSync(marker), false);
  }
});

test('commands receive literal dotenv values and override stale shell configuration', (t) => {
  const literal = '`touch should-not-run` $(echo should-not-run) # literal';
  const { file } = fixture(t, configuration + `OPENAI_OAUTH_API_KEY='${literal}'\n`);
  const result = spawnSync(process.execPath, [join(__dirname, 'production-env.cjs'), file,
    process.execPath, '-e', 'console.log(JSON.stringify([process.env.DATABASE_URL, process.env.OPENAI_OAUTH_API_KEY]))'], {
    env: { ...process.env, NODE_OPTIONS: '', DATABASE_URL: 'stale-database' }, encoding: 'utf8',
  });
  assert.equal(result.status, 0, result.stderr);
  assert.deepEqual(JSON.parse(result.stdout), [database, literal]);
});
