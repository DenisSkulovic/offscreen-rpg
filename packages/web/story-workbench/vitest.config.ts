import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';

export default defineConfig({
  plugins: [react()],
  test: {
    environment: 'happy-dom',
    // eslint-disable-next-line @typescript-eslint/naming-convention -- happy-dom's option name
    environmentOptions: { happyDOM: { url: 'http://localhost:3000' } },
    setupFiles: ['./test/setup.ts'],
    include: ['test/**/*.test.ts', 'test/**/*.test.tsx'],
    clearMocks: true,
    restoreMocks: true,
  },
});
