import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    coverage: {
      include: ['src/**'],
    },
    environment: 'happy-dom',
    environmentOptions: {
      happyDOM: { url: 'http://localhost:3000' },
    },
    setupFiles: ['./test/setup.ts'],
    include: ['src/**/*.spec.{ts,tsx}', 'test/public/**/*.test.ts'],
    clearMocks: true,
    restoreMocks: true,
  },
});
