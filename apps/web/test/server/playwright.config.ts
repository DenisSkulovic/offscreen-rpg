import { defineConfig, devices } from '@playwright/test';

// The built standalone server against a stub API (WEB-REQ-01 statements that only a real server shows).
// Run with `pnpm --filter @offscreen/web test:server`, which builds first.
export default defineConfig({
  testDir: '.',
  testMatch: '**/*.spec.ts',
  globalSetup: './support/global-setup.ts',
  fullyParallel: false,
  workers: 1,
  retries: 0,
  forbidOnly: true,
  timeout: 60_000,
  reporter: [['list']],
  outputDir: '../../test-results/server',
  use: { ...devices['Desktop Chrome'], serviceWorkers: 'block' },
});
