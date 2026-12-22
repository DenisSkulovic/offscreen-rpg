import path from 'node:path';
import { unitTests } from '@offscreen/config/vitest';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    ...unitTests,
    coverage: {
      include: ['src/**'],
    },
    // happy-dom keeps Node's fetch so msw/node can intercept; jsdom's fetch bypasses it.
    environment: 'happy-dom',
    setupFiles: ['./src/test/setup.ts'],
    include: ['src/**/*.{test,spec}.{ts,tsx}'],
    clearMocks: true,
    restoreMocks: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname),
      'server-only': path.resolve(__dirname, './src/test/server-only-stub.ts'),
    },
  },
});
