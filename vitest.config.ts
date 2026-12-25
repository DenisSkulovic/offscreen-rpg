// The tests of what lives outside a workspace: scripts, infrastructure and the checked documents.
import type { ViteUserConfig } from 'vitest/config';

const FOLDERS = '{scripts,infra,work/test,docs/test,.agents/test,.cursor}';

export default {
  test: {
    environment: 'node',
    setupFiles: ['packages/foundation/config/vitest/setup.ts'],
    allowOnly: false,
    restoreMocks: true,
    unstubGlobals: true,
    unstubEnvs: true,
    // Only the lint cases run beside each other: as many as wait share one start of Oxlint.
    maxConcurrency: 200,
    projects: [
      {
        extends: true,
        test: { name: 'unit', include: [`${FOLDERS}/**/*.test.ts`] },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: [`${FOLDERS}/**/*.integration.ts`],
          maxWorkers: 4,
          testTimeout: 10_000,
          hookTimeout: 30_000,
        },
      },
      {
        // The whole system on real services: the test's setup starts and removes them.
        extends: true,
        test: {
          name: 'e2e',
          include: [`${FOLDERS}/**/*.e2e.ts`],
          testTimeout: 60_000,
          hookTimeout: 600_000,
        },
      },
      {
        // Static checks of the repository's own files (`pnpm docs:check`).
        extends: true,
        test: {
          name: 'check',
          include: [`${FOLDERS}/**/*.check.ts`],
          testTimeout: 10_000,
        },
      },
    ],
  },
} satisfies ViteUserConfig;
