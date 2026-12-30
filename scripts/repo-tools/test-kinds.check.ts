// Static check of docs/system/engineering-environment.md, "The three kinds of test are never mixed":
// every test script and every CI test command is, word for word, one listed here.
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'vitest';
import { parse } from 'yaml';
import { z } from 'zod';

const VITEST =
  'node node_modules/@offscreen/config/bin/unit-test-vitest.ts --coverage.enabled --coverage.reporter=json-summary --coverage.reporter=json';

/** A server unit on the shared configuration, `@offscreen/config/vitest/server`. */
const SERVER = {
  unit: 'node node_modules/@offscreen/config/bin/unit-test-vitest.ts --coverage.enabled --project=unit',
  integration:
    'vitest run --project=integration --coverage.enabled --coverage.reportsDirectory=coverage-integration',
};

/** Config runs its own command from its source, with the same configuration. */
const CONFIG_UNIT = 'node bin/unit-test-vitest.ts --project=unit';

/** The permitted test scripts of a workspace. The ones after the comment serve one unit each. */
const SCRIPTS: Readonly<Record<string, readonly string[]>> = {
  'test:unit': [
    SERVER.unit,
    VITEST,
    // Own needs: config, the design system and Web.
    CONFIG_UNIT,
    `${VITEST} --project=unit`,
  ],
  'test:integration': [
    SERVER.integration,
    // Own needs: config, the design system and Web.
    'vitest run --project=integration',
    'vitest run --project browser --project stories-light --project stories-dark',
    'vitest run --project=integration && playwright test -c test/server/playwright.config.ts',
  ],
  'test:e2e': ['playwright test'],
};

const TURBO = '--continue=dependencies-successful --output-logs=new-only';
const ROOT = {
  'test:unit': `turbo run test:unit --concurrency=\${UNIT_TASKS:-4} ${TURBO}`,
  'test:unit:root':
    'node packages/foundation/config/bin/unit-test-vitest.ts --project=unit',
  // Two at a time: every suite makes its own database on the shared server.
  'test:integration': `scripts/with-test-services.sh turbo run test:integration --concurrency=2 ${TURBO}`,
  // Turbo builds what these read first: `turbo run test:integration:infra`.
  'test:integration:infra': 'vitest run --project=integration infra/',
  // Whatever is not infrastructure, so that a new folder is never left out.
  'test:integration:tools':
    "vitest run --project=integration --exclude 'infra/**'",
  'test:e2e': `turbo run test:e2e ${TURBO}`,
  'test:e2e:ui':
    'pnpm --filter @offscreen/web exec playwright install chromium && pnpm --filter @offscreen/web exec playwright test --ui',
  'test:e2e:coverage': 'E2E_COVERAGE=1 pnpm --filter @offscreen/web test:e2e',
  'test:e2e:root': 'vitest run --project=e2e',
};

/** The test commands of each CI job that has any, by the job's name. */
const CI = {
  'Unit tests': ['pnpm test:unit', 'pnpm test:unit:root'],
  'Integration tests (${{ matrix.units }})': [
    'pnpm test:integration ${{ matrix.filters }}',
  ],
  'Integration tests (infrastructure, ${{ matrix.part }})': [
    "pnpm exec turbo run test:integration:infra -- --exclude '${{ matrix.without }}'",
  ],
  'Integration tests (repository tools)': [
    'pnpm exec turbo run test:integration:tools',
  ],
  'Integration tests (components)': [
    'pnpm --filter @offscreen/design-system test:integration',
  ],
  'End-to-end tests (${{ matrix.journeys }})': [
    'pnpm test:e2e:coverage',
    'pnpm exec turbo run test:e2e:root',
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

test("no file uses Node's own test runner", () => {
  const using = files.filter(
    (file) =>
      /\.[cm]?[jt]sx?$/u.test(file) &&
      /(?:from|import|require)\b[ (]*['"]node:test\b/u.test(read(file)),
  );
  assert.deepEqual(using, []);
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
  // Vitest takes its files from the test file lists of its configuration.
  const runs = (unit: string): boolean => {
    const script = scriptsOf(`${unit}/package.json`)['test:unit'];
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
    .filter((file) =>
      [SERVER.unit, CONFIG_UNIT].includes(scriptsOf(file)['test:unit'] ?? ''),
    )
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
