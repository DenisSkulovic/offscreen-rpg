import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

/** It observes Node's HTTP server for its whole process (CFG-46). */
const OWN_PROCESS = ['src/server/request-telemetry.spec.ts'];

export default defineConfig({
  plugins: [react()],
  test: {
    coverage: {
      include: ['src/**'],
    },
    clearMocks: true,
    restoreMocks: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          // happy-dom keeps Node's fetch so msw/node can intercept; jsdom's fetch bypasses it.
          environment: 'happy-dom',
          setupFiles: ['./test/setup.ts'],
          include: [
            'src/**/*.spec.{ts,tsx}',
            'app/**/*.spec.{ts,tsx}',
            '*.spec.{ts,tsx}',
            'test/public/**/*.test.ts',
            'e2e/support/*.test.ts',
          ],
          exclude: OWN_PROCESS,
        },
      },
      {
        extends: true,
        test: {
          name: 'unit-own-process',
          environment: 'node',
          setupFiles: ['./test/setup.ts'],
          include: OWN_PROCESS,
        },
      },
      {
        // The support of the end-to-end tests. Playwright runs test/server.
        extends: true,
        test: {
          name: 'integration',
          environment: 'node',
          include: ['e2e/support/*.integration.ts'],
          testTimeout: 10_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname),
      'server-only': path.resolve(__dirname, './test/server-only-stub.ts'),
    },
  },
});
