import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: { include: ['src/**/*.ts'], exclude: ['src/**/*.spec.ts'] },
    projects: [
      {
        test: {
          name: 'unit',
          include: ['src/**/*.spec.ts', 'test/public/**/*.test.{ts,mjs}'],
        },
      },
      {
        test: {
          name: 'integration',
          include: ['test/integration/**/*.integration.ts'],
          testTimeout: 10_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
});
