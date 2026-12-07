// W6-11 T06. The driver reuses the Playwright runner for the stack and sessions; it opens no browser.
// Run: pnpm exec playwright test -c e2e/measure/playwright.config.ts
import { defineConfig } from '@playwright/test';

export default defineConfig({
  testDir: '.',
  testMatch: '*.measure.ts',
  globalSetup: '../global-setup.ts',
  globalTeardown: '../global-teardown.ts',
  workers: 1,
  retries: 0,
  forbidOnly: true,
  reporter: [['list']],
  outputDir: '../../test-results/measure',
});
