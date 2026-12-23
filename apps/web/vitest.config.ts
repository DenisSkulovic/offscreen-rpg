import path from 'node:path';
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    coverage: {
      include: ['src/**'],
    },
    // happy-dom keeps Node's fetch so msw/node can intercept; jsdom's fetch bypasses it.
    environment: 'happy-dom',
    setupFiles: ['./test/setup.ts'],
    include: [
      'src/**/*.spec.{ts,tsx}',
      'app/**/*.spec.{ts,tsx}',
      '*.spec.{ts,tsx}',
      'test/public/**/*.test.ts',
    ],
    clearMocks: true,
    restoreMocks: true,
  },
  resolve: {
    alias: {
      '@': path.resolve(__dirname),
      'server-only': path.resolve(__dirname, './test/server-only-stub.ts'),
    },
  },
});
