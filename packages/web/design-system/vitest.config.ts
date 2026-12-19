import { storybookTest } from '@storybook/addon-vitest/vitest-plugin';
import { playwright } from '@vitest/browser-playwright';
import react from '@vitejs/plugin-react';
import { defineConfig } from 'vitest/config';

const browser = (project: string) => ({
  enabled: true,
  headless: true,
  provider: playwright(),
  instances: [{ browser: 'chromium' as const, name: project }],
  viewport: { width: 1024, height: 768 },
  expect: {
    toMatchScreenshot: {
      // One baseline per story and scheme, made in the pinned Playwright container.
      resolveScreenshotPath: ({
        arg,
        ext,
        root,
      }: {
        arg: string;
        ext: string;
        root: string;
      }) => `${root}/test/screenshots/${arg}${ext}`,
    },
  },
});

/** Every story renders, passes axe and its play function, in one scheme (DS-36, DS-37). */
const storyProject = (scheme: 'light' | 'dark') => ({
  extends: true as const,
  plugins: [storybookTest({ initialGlobals: { scheme } })],
  test: {
    name: `stories-${scheme}`,
    browser: browser(`stories-${scheme}`),
    provide: { visual: process.env.DS_VISUAL === '1' },
    setupFiles: ['./.storybook/vitest.setup.ts'],
  },
});

export default defineConfig({
  plugins: [react()],
  test: {
    coverage: {
      include: ['src/**'],
      thresholds: { lines: 80, branches: 70 },
    },
    clearMocks: true,
    restoreMocks: true,
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          environment: 'happy-dom',
          setupFiles: ['./test/setup.ts'],
          include: ['test/**/*.test.{ts,tsx}'],
          exclude: ['test/browser/**'],
        },
      },
      {
        extends: true,
        test: {
          name: 'browser',
          include: ['test/browser/**/*.test.{ts,tsx}'],
          browser: browser('browser'),
        },
      },
      storyProject('light'),
      storyProject('dark'),
    ],
  },
});
