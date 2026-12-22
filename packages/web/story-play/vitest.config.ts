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
    environment: 'happy-dom',
    environmentOptions: {
      happyDOM: { url: 'http://localhost:3000' },
    },
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    clearMocks: true,
    restoreMocks: true,
  },
});
