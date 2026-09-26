import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: './test/browser',
  fullyParallel: false,
  workers: 1,
  timeout: 45_000,
  expect: { timeout: 15_000 },
  use: {
    baseURL: 'http://127.0.0.1:3012',
    headless: true,
    channel: process.env.PLAYWRIGHT_CHANNEL || 'chrome',
    viewport: { width: 1440, height: 1050 },
    screenshot: 'only-on-failure',
    trace: 'retain-on-failure',
  },
  webServer: {
    command: 'env -u NODE_OPTIONS node node_modules/next/dist/bin/next start --hostname 127.0.0.1 --port 3012',
    url: 'http://127.0.0.1:3012/maze',
    reuseExistingServer: false,
    timeout: 60_000,
  },
});
