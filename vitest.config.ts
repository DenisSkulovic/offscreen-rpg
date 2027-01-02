// The tests of what lives outside a workspace: scripts, infrastructure and the checked documents.
import type { ViteUserConfig } from 'vitest/config';

const FOLDERS = '{scripts,infra,docs/test,.agents/test,.cursor}';

/** Two tests that write files, and so belong to the integration tests whatever their name says. */
const MISNAMED =
  'infra/environments/release/web-{artifact-fixture,e1-artifact-qualification}.test.mjs';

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
        test: {
          name: 'unit',
          include: [`${FOLDERS}/**/*.test.{ts,mjs}`],
          exclude: ['**/node_modules/**', MISNAMED],
        },
      },
      {
        extends: true,
        test: {
          name: 'integration',
          include: [`${FOLDERS}/**/*.integration.{ts,mjs}`, MISNAMED],
          maxWorkers: 4,
          // After the unit tests where a run has both: the two have different numbers of workers.
          sequence: { groupOrder: 1 },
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
        // Workers without Node's `development` condition, which Vitest adds and which makes
        // micromark load its build with assertions: DOC-2, which parses every linked page, takes
        // about twice as long with it. A plugin, because Vitest's own list is joined to any
        // list set here, not replaced by it.
        plugins: [
          {
            name: 'check-without-development-condition',
            configResolved(config) {
              (config.ssr.resolve ??= {}).conditions = ['node'];
            },
          },
        ],
        test: {
          name: 'check',
          include: [`${FOLDERS}/**/*.check.ts`],
          testTimeout: 10_000,
        },
      },
    ],
  },
} satisfies ViteUserConfig;
