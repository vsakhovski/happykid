import { defineConfig } from '@playwright/test';

const baseURL = 'http://127.0.0.1:14200';
export default defineConfig({
  testDir: './tests/e2e',
  use: { baseURL, browserName: 'chromium' },
  webServer: {
    command: 'node scripts/dev.mjs --test',
    url: baseURL,
    timeout: 90000,
    reuseExistingServer: false,
  },
  projects: [
    { name: 'desktop', use: { viewport: { width: 1280, height: 800 } } },
    { name: 'mobile', use: { viewport: { width: 375, height: 720 } } },
  ],
});
