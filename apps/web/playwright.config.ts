import { defineConfig, devices } from '@playwright/test';

// No `webServer` block: the global setup starts the whole application.
// `baseURL` is only known after the setup picked a free port, so `e2e/fixtures/test.ts` supplies it.
export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  fullyParallel: true,
  // Each worker holds one `game_runtime` connection for fixtures; the bootstrap role is limited to 8.
  workers: 4,
  // A case of one behavior is done in under 3 s; a journey raises this to 30 s itself.
  timeout: 15_000,
  retries: 0,
  forbidOnly: true,
  reporter: [['list']],
  outputDir: './test-results',
  use: {
    // With `retries: 0` a first-retry trace never exists; keep the trace of a failed case instead.
    trace: 'retain-on-failure',
    ...devices['Desktop Chrome'],
    // A service worker would bypass the route guard.
    serviceWorkers: 'block',
  },
});
