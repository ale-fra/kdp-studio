/* eslint-disable @typescript-eslint/no-require-imports -- PM2 loads CommonJS configuration. */
const { loadProductionEnv } = require('./scripts/production-env.cjs');
const productionEnv = loadProductionEnv();

module.exports = {
  apps: [
    {
      name: 'kdp-web',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3010',
      cwd: '/opt/kdp-image-variant-studio/current',
      env: { ...productionEnv },
    },
    {
      name: 'kdp-worker',
      script: 'src/worker/index.ts',
      interpreter: 'node',
      node_args: '--import tsx',
      cwd: '/opt/kdp-image-variant-studio/current',
      env: { ...productionEnv, WORKER_ID: productionEnv.WORKER_ID || 'kdp-worker-1' },
    },
  ],
};
