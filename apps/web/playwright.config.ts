import { defineConfig, devices } from '@playwright/test';

// W6-11 T01. No `webServer` block: the global setup owns the whole stack so fault cases can restart it.
// `baseURL` is only known after the setup picked a free port, so `e2e/fixtures/test.ts` supplies it.
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  fullyParallel: true,
  // Each worker holds one `game_runtime` connection for fixtures; the bootstrap role is limited to 8.
  workers: 4,
  retries: 0,
  forbidOnly: true,
  reporter: [['list']],
  outputDir: './test-results',
  use: {
    // With `retries: 0` a first-retry trace never exists; keep the trace of a failed case instead.
    trace: 'retain-on-failure',
    // A service worker would bypass the route guard.
    serviceWorkers: 'block',
  },
  projects: [
    {
      name: 'desktop',
      use: { ...devices['Desktop Chrome'] },
      grepInvert: /@narrow/,
    },
    {
      name: 'narrow',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 320, height: 720 },
      },
      grep: /@narrow/,
    },
  ],
});
