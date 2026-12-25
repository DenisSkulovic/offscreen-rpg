import { fileURLToPath } from 'node:url';

import type { ViteUserConfig } from 'vitest/config';

/** The project whose files change their process for good, so that each has its own (CFG-46). */
export const OWN_PROCESS = 'unit-own-process';

const server = {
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

/**
 * The Vitest configuration of a server workspace (CFG-18 to CFG-20).
 * @public Its `vitest.config.ts` exports it, or extends it with `mergeConfig`.
 */
// eslint-disable-next-line import-x/no-default-export -- Vitest loads a configuration from its default export
export default server;

/**
 * The same configuration for a workspace with unit test files that change their process for good:
 * each file named here has a process of its own (CFG-46).
 * @public A `vitest.config.ts` exports it, or extends it with `mergeConfig`.
 */
export function serverWithOwnProcess(files: string[]): ViteUserConfig {
  return {
    test: {
      ...server.test,
      projects: [
        ...server.test.projects.map((project) => ({
          ...project,
          test: { ...project.test, exclude: files },
        })),
        { extends: true, test: { name: OWN_PROCESS, include: files } },
      ],
    },
  };
}
