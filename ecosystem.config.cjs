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
      script: 'src/worker/index.ts',
      interpreter: 'node',
      node_args: '--import tsx',
      cwd: '/opt/kdp-image-variant-studio/current',
      env: { NODE_ENV: 'production', WORKER_ID: 'kdp-worker-1' },
    },
  ],
};
