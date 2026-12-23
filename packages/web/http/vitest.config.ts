import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    coverage: {
      include: ['src/**'],
    },
    environment: 'node',
    include: ['src/**/*.spec.{ts,tsx}', 'test/public/**/*.test.ts'],
    clearMocks: true,
    restoreMocks: true,
  },
});
