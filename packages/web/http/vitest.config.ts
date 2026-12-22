import { unitTests } from '@offscreen/config/vitest';
import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    ...unitTests,
    coverage: {
      include: ['src/**'],
    },
    environment: 'node',
    include: ['test/**/*.test.ts'],
    clearMocks: true,
    restoreMocks: true,
  },
});
