module.exports = {
  apps: [
    {
      name: 'kdp-web',
      script: 'node_modules/next/dist/bin/next',
      args: 'start -p 3010',
      cwd: '/opt/kdp-image-variant-studio/current',
      env: { NODE_ENV: 'production' },
    },
    {
      name: 'kdp-worker',
      script: 'node_modules/.bin/tsx',
      args: 'src/worker/index.ts',
      cwd: '/opt/kdp-image-variant-studio/current',
      env: { NODE_ENV: 'production', WORKER_ID: 'kdp-worker-1' },
    },
  ],
};
