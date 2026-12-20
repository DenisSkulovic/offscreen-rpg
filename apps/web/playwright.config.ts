import { defineConfig, devices } from '@playwright/test';

// W6-11 T01. No `webServer` block: the global setup owns the whole stack so fault cases can restart it.
// `baseURL` is only known after the setup picked a free port, so `e2e/fixtures/test.ts` supplies it.
const workbench = process.env.OFFSCREEN_E2E_PROFILE === 'workbench';

export default defineConfig({
  testDir: './e2e',
  testMatch: '**/*.spec.ts',
  globalSetup: './e2e/global-setup.ts',
  globalTeardown: './e2e/global-teardown.ts',
  fullyParallel: true,
  // Each worker holds one `game_runtime` connection for fixtures; the bootstrap role is limited to 8.
  // The workbench cases share two inspectors and compare model-call counts, so they run one at a time.
  workers: workbench ? 1 : 4,
  // `next dev` compiles each route on its first request.
  ...(workbench && { timeout: 120_000, expect: { timeout: 20_000 } }),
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
      grepInvert: /@narrow|@quiet/,
    },
    {
      name: 'narrow',
      use: {
        ...devices['Desktop Chrome'],
        viewport: { width: 320, height: 720 },
      },
      grep: /@narrow/,
    },
    {
      // A case that counts the shared stack's model calls runs after every other case has finished,
      // so no other worker's story can add a call to the count.
      name: 'quiet',
      use: { ...devices['Desktop Chrome'] },
      grep: /@quiet/,
      dependencies: ['desktop', 'narrow'],
    },
  ],
});
