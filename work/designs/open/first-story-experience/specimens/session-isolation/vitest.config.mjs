/* eslint-disable -- disposable investigation specimen, not product source */
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vitest/config';

const repo = fileURLToPath(new URL('../../../../../../', import.meta.url));

export default defineConfig({
  plugins: [react()],
  resolve: {
    alias: {
      '@repo': repo.replace(/\/$/, ''),
      '@offscreen/story-play/schemas': `${repo}packages/domain/story-play/dist/src/schemas/index.js`,
    },
    dedupe: ['react', 'react-dom', '@tanstack/react-query'],
  },
  server: { fs: { allow: [repo] } },
  test: {
    environment: 'happy-dom',
    environmentOptions: { happyDOM: { url: 'http://localhost:3000' } },
    include: ['tests/**/*.test.ts', 'tests/**/*.test.tsx'],
    restoreMocks: true,
    testTimeout: 8000,
  },
});
