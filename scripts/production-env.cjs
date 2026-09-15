/* eslint-disable @typescript-eslint/no-require-imports -- PM2 loads CommonJS configuration. */
const { readFileSync } = require('node:fs');
const { parseEnv } = require('node:util');
const { spawnSync } = require('node:child_process');
const { join } = require('node:path');

const DEFAULT_ENV_FILE = '/opt/kdp-image-variant-studio/.env.production';

function loadProductionEnv(file = process.env.KDP_ENV_FILE || DEFAULT_ENV_FILE) {
  // Clear removed optional settings as well: PM2 otherwise keeps their old values.
  const keys = Object.keys(parseEnv(readFileSync(join(__dirname, '../.env.example'), 'utf8')));
  const env = { ...Object.fromEntries(keys.map((key) => [key, ''])), ...parseEnv(readFileSync(file, 'utf8')) };
  let database;
  try { database = new URL(env.DATABASE_URL); } catch {
    throw new Error('DATABASE_URL must be configured in the production environment file.');
  }
  if (!['postgres:', 'postgresql:'].includes(database.protocol)
    || database.pathname !== '/kdp_image_studio'
    || database.searchParams.get('schema') !== 'kdp_image_studio') {
    throw new Error('Production DATABASE_URL must use the dedicated kdp_image_studio database and schema.');
  }
  if (env.AI_PROVIDER !== 'openai_oauth_bridge' || !env.OPENAI_OAUTH_IMAGE_MODEL.trim()) {
    throw new Error('Production must explicitly configure the OpenAI OAuth bridge and image model.');
  }
  if (env.SVG_TRACE_OPTIONS_JSON?.trim()) {
    let options;
    try { options = JSON.parse(env.SVG_TRACE_OPTIONS_JSON); } catch {
      throw new Error('SVG_TRACE_OPTIONS_JSON must contain valid JSON.');
    }
    if (!options || typeof options !== 'object' || Array.isArray(options)) {
      throw new Error('SVG_TRACE_OPTIONS_JSON must contain a JSON object.');
    }
  }
  let endpoint;
  try { endpoint = new URL(env.SVG_TRACE_ENDPOINT || 'http://tracer.home/trace'); } catch {
    throw new Error('SVG_TRACE_ENDPOINT must be an HTTP URL.');
  }
  if (!['http:', 'https:'].includes(endpoint.protocol)) throw new Error('SVG_TRACE_ENDPOINT must be an HTTP URL.');
  return {
    ...env,
    KDP_STORAGE_FORCE_PATH_STYLE: env.KDP_STORAGE_FORCE_PATH_STYLE || 'true',
    NODE_ENV: 'production',
    NODE_OPTIONS: '',
    WORKER_ID: env.WORKER_ID || 'kdp-worker-1',
  };
}

module.exports = { loadProductionEnv };

if (require.main === module) {
  try {
    const [file, command, ...args] = process.argv.slice(2);
    const env = { ...process.env, ...loadProductionEnv(file) };
    delete env.NODE_OPTIONS;
    if (!command) {
      console.log('Production environment valid.');
    } else {
      const result = spawnSync(command, args, { env, stdio: 'inherit' });
      if (result.error) throw result.error;
      process.exitCode = result.status ?? 1;
    }
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}
