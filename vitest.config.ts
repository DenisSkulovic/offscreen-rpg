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
