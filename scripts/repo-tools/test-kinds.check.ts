// Static check of docs/system/engineering-environment.md, "The three kinds of test are never mixed":
// every test script and every CI test command is, word for word, one listed here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

const UNIT = 'node node_modules/@offscreen/config/bin/unit-test.ts ';
const VITEST =
  'node node_modules/@offscreen/config/bin/unit-test-vitest.ts --coverage.enabled --coverage.reporter=json-summary --coverage.reporter=json';
const INTEGRATION = 'node --test --test-concurrency=1 ';

/** A server unit on the shared configuration, `@offscreen/config/vitest/server`. */
const SERVER = {
  unit: 'node node_modules/@offscreen/config/bin/unit-test-vitest.ts --coverage.enabled --project=unit',
  integration:
    'vitest run --project=integration --coverage.enabled --coverage.reportsDirectory=coverage-integration',
};

/** The permitted test scripts of a workspace. The ones after the comment serve one unit each. */
const SCRIPTS: Readonly<Record<string, readonly string[]>> = {
  'test:unit': [
    SERVER.unit,
    VITEST,
    // Own needs: config, the design system and Web.
    "node bin/unit-test.ts 'test/**/*.test.ts'",
    `${VITEST} --project=unit`,
    `${UNIT}'e2e/support/*.test.mjs' && ${VITEST}`,
  ],
  'test:integration': [
    SERVER.integration,
    `${INTEGRATION}'test/**/*.integration.ts'`,
    // Own needs: the design system and Web.
    'vitest run --project browser --project stories-light --project stories-dark',
    "node --test 'e2e/support/*.integration.mjs' && playwright test -c test/server/playwright.config.ts",
  ],
  'test:e2e': ['playwright test'],
};

const TURBO = '--continue=dependencies-successful --output-logs=new-only';
/** Two tests that write files are named .test: only the owner releases changes to that folder. */
const MISNAMED =
  'infra/environments/release/web-{artifact-fixture,e1-artifact-qualification}.test.mjs';
const ROOT = {
  'test:unit': `turbo run test:unit --concurrency=\${UNIT_TASKS:-4} ${TURBO}`,
  'test:unit:root':
    "node packages/foundation/config/bin/unit-test-vitest.ts --project=unit && node packages/foundation/config/bin/unit-test.ts '{infra,scripts}/**/!(web-artifact-fixture|web-e1-artifact-qualification).test.mjs'",
  // Two at a time: every suite makes its own database on the shared server.
  'test:integration': `turbo run test:integration --concurrency=2 ${TURBO}`,
  'test:integration:root': `turbo run build --filter=@offscreen/api --filter=@offscreen/web^... && vitest run --project=integration && node --test --test-concurrency=4 '{infra,scripts}/**/*.integration.mjs' '${MISNAMED}'`,
  'test:e2e': `turbo run test:e2e ${TURBO}`,
  'test:e2e:ui':
    'pnpm --filter @offscreen/web exec playwright install chromium && pnpm --filter @offscreen/web exec playwright test --ui',
  'test:e2e:coverage': 'E2E_COVERAGE=1 pnpm --filter @offscreen/web test:e2e',
  'test:e2e:root':
    "turbo run build --filter=@offscreen/api --filter=@offscreen/web^... && node --test --test-force-exit 'infra/**/*.e2e.mjs'",
};

/** The test commands of each CI job that has any, by the job's name. */
const CI = {
  'Unit tests': ['pnpm test:unit', 'pnpm test:unit:root'],
  'Integration tests (${{ matrix.units }})': [
    'pnpm test:integration ${{ matrix.filters }}',
  ],
  'Integration tests (infrastructure and tools)': [
    'pnpm test:integration:root',
  ],
  'Integration tests (components)': [
    'pnpm --filter @offscreen/design-system test:integration',
  ],
  'End-to-end tests (${{ matrix.journeys }})': [
    'pnpm test:e2e:coverage',
    'pnpm test:e2e:root',
  ],
};

const manifestSchema = z.object({
  scripts: z.record(z.string(), z.string()).default({}),
});
const workflowSchema = z.object({
  jobs: z.record(
    z.string(),
    z.object({
      name: z.string().optional(),
      steps: z.array(z.object({ run: z.string().default('') })).default([]),
    }),
  ),
});

const read = (file: string): string => readFileSync(file, 'utf8');
// Tracked files and new ones, so the check sees a test before it is committed.
const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
)
  .split('\n')
  .filter((file) => existsSync(file) && !file.includes('/prototypes/'));
const scriptsOf = (manifest: string) =>
  manifestSchema.parse(JSON.parse(read(manifest))).scripts;
const testScripts = (manifest: string) =>
  Object.entries(scriptsOf(manifest)).filter(([name]) =>
    name.startsWith('test'),
  );

test('every test script is one of the listed ones', () => {
  assert.deepEqual(Object.fromEntries(testScripts('package.json')), ROOT);
  const other = files
    .filter((file) => file.endsWith('/package.json'))
    .flatMap((file) =>
      testScripts(file)
        .filter(([name, script]) => !SCRIPTS[name]?.includes(script))
        .map(([name, script]) => `${file} ${name}: ${script}`),
    );
  assert.deepEqual(other, []);
});

test('every test file is named after a kind its unit has a script for', () => {
  const kinds: Readonly<Record<string, string>> = {
    test: 'test:unit',
    integration: 'test:integration',
  };
  const kindOf = (file: string, suffix: string) =>
    suffix === 'spec' && !file.includes('/e2e/')
      ? 'test:unit'
      : (kinds[suffix] ?? 'test:e2e');
  // The root scripts run the tests of every other folder.
  const units = files
    .filter((file) =>
      /^(?:apps|packages|tools)\/.*\/package\.json$/u.test(file),
    )
    .map((file) => path.dirname(file));
  const lost = files.filter((file) => {
    const [, suffix] =
      /\.(test|integration|e2e|spec)\.m?[jt]sx?$/u.exec(file) ?? [];
    if (!suffix) {
      return false;
    }
    const unit = units.find((each) => file.startsWith(`${each}/`));
    return unit && !scriptsOf(`${unit}/package.json`)[kindOf(file, suffix)];
  });
  assert.deepEqual(lost, []);
});

/** The first folder of each spec of a unit that keeps specs in its src/, `''` for its root. */
const specFolders = (unit: string): string[] =>
  files
    .filter(
      (file) => file.startsWith(`${unit}/`) && /\.spec\.tsx?$/u.test(file),
    )
    .map((file) => file.slice(unit.length + 1))
    .map((file) => (file.includes('/') ? file.replace(/\/.*$/u, '') : ''))
    .filter((folder) => folder !== 'e2e');

test('a unit with specs in its src/ runs them', () => {
  const units = files
    .map(
      (file) => /^((?:apps|packages)\/.*?)\/src\/.*\.spec\./u.exec(file)?.[1],
    )
    .filter((unit) => unit !== undefined);
  // Vitest takes its files from the test file lists of its configuration, the other script from
  // its pattern.
  const runs = (unit: string): boolean => {
    const script = scriptsOf(`${unit}/package.json`)['test:unit'] ?? '';
    if (!script.includes('unit-test-vitest')) {
      return script.includes('{spec,test}');
    }
    if (script === SERVER.unit) {
      return true;
    } // checked file by file below
    const config = read(`${unit}/vitest.config.ts`).replace(/\/\/.*$/gmu, '');
    const lists = [...config.matchAll(/\binclude: \[([^\]]*)\]/gu)]
      .map(([, list]) => list)
      .join();
    return specFolders(unit).every((folder) =>
      lists.includes(`'${folder && `${folder}/**/`}*.spec.{ts,tsx}'`),
    );
  };
  const idle = [...new Set(units)].filter((unit) => !runs(unit));
  assert.deepEqual(idle, []);
});

/** What the two projects of the shared server configuration run (CFG-18). */
const SERVER_TESTS =
  /^(?:(?:src|scripts)\/.*\.(?:spec|integration)|test\/public\/.*\.test|test\/.*\.integration)\.ts$/u;

test('a server unit on Vitest has no test file that neither project runs', () => {
  const units = files
    .filter((file) => file.endsWith('/package.json'))
    .filter((file) => scriptsOf(file)['test:unit'] === SERVER.unit)
    .map((file) => path.dirname(file));
  const skipped = files.filter((file) => {
    const unit = units.find((each) => file.startsWith(`${each}/`));
    return (
      unit &&
      /\.(?:spec|test|integration)\.[cm]?[jt]sx?$/u.test(file) &&
      !SERVER_TESTS.test(file.slice(unit.length + 1))
    );
  });
  assert.deepEqual(skipped, []);
});

test('every CI job runs the test commands listed for it, and no other job runs any', () => {
  const found = files
    .filter((file) => /^\.github\/workflows\/.*\.ya?ml$/u.test(file))
    .flatMap((file) =>
      Object.values(workflowSchema.parse(parse(read(file))).jobs),
    )
    .map(({ name = '', steps }) => ({
      name,
      runs: steps
        .map(({ run }) => run)
        .filter((run) => /test:|--test|vitest|playwright test/u.test(run)),
    }))
    .filter(({ runs }) => runs.length > 0)
    .map(({ name, runs }) => [name, runs]);
  assert.deepEqual(Object.fromEntries(found), CI);
});
