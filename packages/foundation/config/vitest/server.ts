import { fileURLToPath } from 'node:url';

import type { ViteUserConfig } from 'vitest/config';

/**
 * The Vitest configuration of a server workspace (CFG-18 to CFG-20).
 * @public Its `vitest.config.ts` exports it, or extends it with `mergeConfig`.
 */
// eslint-disable-next-line import-x/no-default-export -- Vitest loads a configuration from its default export
export default {
  test: {
    environment: 'node',
    setupFiles: [fileURLToPath(new URL('setup.ts', import.meta.url))],
    allowOnly: false,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    coverage: {
      include: ['src/**/*.ts'],
      exclude: ['src/**/*.spec.ts', 'src/**/*.integration.ts'],
      reporter: ['json-summary', 'json', 'text-summary'],
    },
    projects: [
      {
        extends: true,
        test: {
          name: 'unit',
          include: ['{src,scripts}/**/*.spec.ts', 'test/public/**/*.test.ts'],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: ['{test,src,scripts}/**/*.integration.ts'],
          testTimeout: 10_000,
          hookTimeout: 30_000,
        },
      },
    ],
  },
} satisfies ViteUserConfig;
