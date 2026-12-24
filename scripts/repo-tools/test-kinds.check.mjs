// Static check of docs/system/engineering-environment.md, "The three kinds of test are never mixed":
// every test script and every CI test command is, word for word, one listed here.
// Run: node --test scripts/repo-tools/test-kinds.check.mjs
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { test } from 'node:test';
import { parse } from 'yaml';

const COMPILE = 'rm -rf build && tsc -p tsconfig.test.json && ';
const COVER =
  'c8 --reporter=json-summary --reporter=json --reporter=text-summary --report-dir coverage ';
// c8 leaves out *.test.* files by itself, not *.spec.*; naming one exclusion drops its own list.
const COVER_SPECS = `${COVER}--exclude='test/**' --exclude='**/*.spec.*' `;
const UNIT = 'node node_modules/@offscreen/config/bin/unit-test.mjs ';
const VITEST =
  'node node_modules/@offscreen/config/bin/unit-test-vitest.mjs --coverage.enabled --coverage.reporter=json-summary --coverage.reporter=json';
const INTEGRATION = 'node --test --test-concurrency=1 ';

/** A server unit on the shared configuration, `@offscreen/config/vitest/server`. */
const SERVER = {
  unit: 'node node_modules/@offscreen/config/bin/unit-test-vitest.mjs --coverage.enabled --project=unit',
  integration:
    'vitest run --project=integration --coverage.enabled --coverage.reportsDirectory=coverage-integration',
};

/** The permitted test scripts of a workspace. The ones after the comment serve one unit each. */
const SCRIPTS = {
  'test:unit': [
    SERVER.unit,
    `${COVER}${UNIT}'test/**/*.test.{mjs,ts}'`,
    `${COMPILE}${COVER}${UNIT}'{build,scripts,test}/**/*.test.{js,mjs}'`,
    `${COMPILE}${COVER_SPECS}${UNIT}'{build,scripts,test}/**/*.{spec,test}.{js,mjs}'`,
    VITEST,
    // Own needs: config, verification, the design system and Web.
    "node bin/unit-test.mjs 'test/**/*.test.mjs'",
    `${UNIT}'{runner,suites}/**/*.test.mjs'`,
    `${VITEST} --project=unit`,
    `${UNIT}'e2e/support/*.test.mjs' && ${VITEST}`,
  ],
  'test:integration': [
    SERVER.integration,
    `${INTEGRATION}'test/**/*.integration.{mjs,ts}'`,
    `${COMPILE}${INTEGRATION}'{build,scripts}/**/*.integration.{js,mjs}'`,
    // Own needs: verification, Story Play, the API, the design system, Web and Temporal Payloads.
    "node --test 'runner/**/*.integration.mjs'",
    `${COMPILE}node --test --test-concurrency=4 '{build,scripts}/**/*.integration.{js,mjs}'`,
    `pnpm -C ../../packages/domain/story-play exec tsc -p tsconfig.test.json && ${INTEGRATION}'test/**/*.integration.{mjs,ts}'`,
    'vitest run --project browser --project stories-light --project stories-dark',
    "node --test 'e2e/support/*.integration.mjs' && playwright test -c test/server/playwright.config.ts",
    `timeout --kill-after=10s 300s unshare --user --map-root-user --net -- sh -c 'ip link set lo up && exec env -i TEMPORAL_CLI="$1" "$2" --test test/integration/*.integration.ts' sh "\${TEMPORAL_CLI:?}" "$(command -v node)"`,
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
    "node packages/foundation/config/bin/unit-test.mjs '{infra,scripts,work/test,.cursor}/**/!(web-artifact-fixture|web-e1-artifact-qualification).test.mjs'",
  // Two at a time: every suite makes its own database on the shared server.
  'test:integration': `turbo run test:integration --concurrency=2 ${TURBO}`,
  'test:integration:root': `turbo run build --filter=@offscreen/api --filter=@offscreen/web^... && node --test --test-concurrency=4 '{infra,scripts,work/test,.cursor}/**/*.integration.mjs' '${MISNAMED}'`,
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

const read = (file) => readFileSync(file, 'utf8');
// Tracked files and new ones, so the check sees a test before it is committed.
const files = execFileSync(
  'git',
  ['ls-files', '--cached', '--others', '--exclude-standard'],
  { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 },
)
  .split('\n')
  .filter((file) => existsSync(file) && !file.includes('/prototypes/'));
const scriptsOf = (manifest) => JSON.parse(read(manifest)).scripts ?? {};
const testScripts = (manifest) =>
  Object.entries(scriptsOf(manifest)).filter(([name]) => /^test/u.test(name));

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
  const kinds = { test: 'test:unit', integration: 'test:integration' };
  const kindOf = (file, suffix) =>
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
    if (!suffix) return false;
    const unit = units.find((each) => file.startsWith(`${each}/`));
    return unit && !scriptsOf(`${unit}/package.json`)[kindOf(file, suffix)];
  });
  assert.deepEqual(lost, []);
});

/** The first folder of each spec of a unit that keeps specs in its src/, `''` for its root. */
const specFolders = (unit) =>
  files
    .filter(
      (file) => file.startsWith(`${unit}/`) && /\.spec\.tsx?$/u.test(file),
    )
    .map((file) => file.slice(unit.length + 1))
    .map((file) => (file.includes('/') ? file.split('/')[0] : ''))
    .filter((folder) => folder !== 'e2e');

test('a unit with specs in its src/ runs them', () => {
  const units = files
    .map(
      (file) => /^((?:apps|packages)\/.*?)\/src\/.*\.spec\./u.exec(file)?.[1],
    )
    .filter(Boolean);
  // Vitest takes its files from the test file lists of its configuration, the other script from
  // its pattern.
  const runs = (unit) => {
    const script = scriptsOf(`${unit}/package.json`)['test:unit'] ?? '';
    if (!script.includes('unit-test-vitest'))
      return script.includes('{spec,test}');
    if (script === SERVER.unit) return true; // checked file by file below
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
    .flatMap((file) => Object.values(parse(read(file)).jobs))
    .map(({ name, steps = [] }) => [
      name,
      steps
        .map(({ run = '' }) => run)
        .filter((run) => /test:|--test|vitest|playwright test/u.test(run)),
    ])
    .filter(([, runs]) => runs.length > 0);
  assert.deepEqual(Object.fromEntries(found), CI);
});
