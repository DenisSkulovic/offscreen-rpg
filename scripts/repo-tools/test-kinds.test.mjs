// Specification tests of docs/system/engineering-environment.md, "The three kinds of test are never
// mixed" and "Unit tests are instant": one small repository without a departure, and one departure at
// a time.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { testKindProblems } from './test-kinds.mjs';
import { CHECKS } from './test-kinds/scripts.mjs';

const NODE_UNIT =
  'node node_modules/@offscreen/config/bin/unit-test.mjs test/*.test.mjs';
const VITEST_UNIT =
  'node node_modules/@offscreen/config/bin/unit-test-vitest.mjs --coverage.enabled --coverage.reporter=json-summary --coverage.reporter=json';
const command = (kind) => `node scripts/repo-tools/run-tests.mjs ${kind}`;
const workflow = (jobs) => JSON.stringify({ jobs });
const run = (name, ...commands) => ({
  name,
  steps: commands.map((text) => ({ run: text })),
});

/** The text of every file of a repository that keeps the rules; JSON is YAML too. */
const REPOSITORY = {
  'package.json': {
    scripts: {
      check:
        'turbo run build typecheck lint --concurrency=4 && pnpm -s test:unit',
      coverage: 'pnpm -s test:unit',
      'docs:check': `pnpm check:trace && node --test ${CHECKS.join(' ')}`,
      'check:trace': 'node scripts/repo-tools/check-trace.mjs',
      'test:unit': command('test:unit'),
      'test:integration': command('test:integration'),
      'test:e2e': command('test:e2e'),
    },
  },
  'turbo.json': {
    tasks: {
      build: { dependsOn: ['^build'] },
      'test:unit': { dependsOn: ['build'] },
      'test:integration': { dependsOn: ['build'] },
    },
  },
  'packages/a/package.json': {
    scripts: {
      build: 'tsc -p tsconfig.json',
      'test:unit': `rm -rf build && tsc -p tsconfig.test.json && ${NODE_UNIT}`,
      'test:integration': 'node --test test/integration/*.integration.mjs',
    },
  },
  'packages/a/test/a.test.mjs': '',
  'packages/a/test/integration/a.integration.mjs': '',
  'packages/web/package.json': { scripts: { 'test:unit': VITEST_UNIT } },
  'packages/web/vitest.config.ts': "include: ['test/**/*.test.tsx']",
  'packages/web/test/a.test.tsx': '',
  ...Object.fromEntries(CHECKS.map((file) => [file, ''])),
  '.githooks/pre-push':
    'pnpm -s docs:check\nturbo typecheck lint\nturbo test:unit # not test:e2e',
  '.github/actions/setup/action.yml': 'run: pnpm install',
  'scripts/services.sh': 'docker run postgres',
  '.github/workflows/code.yml': workflow({
    static: run('Static checks', 'pnpm docs:check'),
    unit: run('Unit tests', 'pnpm test:unit'),
    integration: {
      ...run(
        'Integration tests',
        'pnpm test:integration ${{ matrix.filters }}',
      ),
      strategy: {
        matrix: {
          include: [
            { filters: '--filter=@offscreen/a' },
            { filters: '--filter=!@offscreen/a --filter=!@offscreen/web' },
          ],
        },
      },
    },
    components: run(
      'Integration tests (components)',
      'pnpm --filter @offscreen/web test:integration',
    ),
    e2e: run('End-to-end tests', 'pnpm test:e2e'),
  }),
};

/** The problems of the repository with some files replaced; a function edits a manifest. */
function problems(edits = {}) {
  const repository = { ...REPOSITORY };
  for (const [file, edit] of Object.entries(edits))
    if (typeof edit === 'function') {
      const value = structuredClone(repository[file] ?? {});
      edit(value);
      repository[file] = value;
    } else repository[file] = edit;
  return testKindProblems({
    files: Object.keys(repository),
    read: (file) =>
      typeof repository[file] === 'string'
        ? repository[file]
        : JSON.stringify(repository[file]),
  });
}
const script = (name, text) => (manifest) => {
  manifest.scripts[name] = text;
};
/** The workflow with one more job, or a changed one. */
const job = (id, value) => {
  const { jobs } = JSON.parse(REPOSITORY['.github/workflows/code.yml']);
  return {
    '.github/workflows/code.yml': workflow({
      ...jobs,
      [id]: { ...jobs[id], ...value },
    }),
  };
};
const UNIT = 'packages/a/package.json';

test('a repository that keeps the kinds apart has no problem', () => {
  assert.deepEqual(problems(), []);
});

const DEPARTURES = {
  'a root script that chains two kinds': [
    {
      'package.json': script('all', 'pnpm test:unit && pnpm test:integration'),
    },
    /root all: leads to test:unit, test:integration/,
  ],
  'a root script that leads to a kind through another script': [
    {
      'package.json': ({ scripts }) => {
        scripts.outer = 'pnpm run inner';
        scripts.inner = 'pnpm test:integration';
      },
    },
    /root outer: leads to test:integration/,
  ],
  'a script named after no kind': [
    { [UNIT]: script('test:fast', NODE_UNIT) },
    /test:fast: no such kind/,
  ],
  'a unit script with another kind appended': [
    { [UNIT]: script('test:unit', `${NODE_UNIT} && pnpm test:integration`) },
    /test:unit: not a permitted form: pnpm test:integration/,
  ],
  'a unit script that runs an integration file': [
    {
      [UNIT]: script(
        'test:unit',
        `${NODE_UNIT} test/integration/a.integration.mjs`,
      ),
    },
    /test:unit: not a permitted form/,
  ],
  'a unit script with a bare node runner': [
    { [UNIT]: script('test:unit', 'node --test test/*.test.mjs') },
    /test:unit: not a permitted form/,
  ],
  'a unit script with a bare Vitest runner': [
    { 'packages/web/package.json': script('test:unit', 'vitest run') },
    /test:unit: not a permitted form/,
  ],
  'an integration script that runs a unit test': [
    { [UNIT]: script('test:integration', 'node --test test/*.test.mjs') },
    /test:integration: not a permitted form/,
  ],
  'node with a loader before --test': [
    { [UNIT]: script('verify', 'node --import tsx --test test/a.ts') },
    /verify: starts a test runner/,
  ],
  'a Vitest configuration that takes files of another kind': [
    {
      'packages/web/vitest.config.ts':
        "include: ['test/**/*.test.tsx', 'test/**/*.integration.tsx']",
      'packages/web/test/b.integration.tsx': '',
    },
    /packages\/web test:unit: runs packages\/web\/test\/b\.integration\.tsx/,
  ],
  'a task that waits for a test task': [
    {
      'turbo.json': ({ tasks }) => {
        tasks['test:unit'].dependsOn.push('test:integration');
      },
    },
    /turbo test:unit: waits for test:integration/,
  ],
  'a task of one unit that waits for a test task of another': [
    {
      'turbo.json': ({ tasks }) => {
        tasks.build.dependsOn.push('@offscreen/a#test:integration');
      },
    },
    /turbo build: waits for @offscreen\/a#test:integration/,
  ],
  'a unit that configures tasks itself': [
    { 'packages/a/turbo.json': '{}' },
    /only the root configures tasks/,
  ],
  'a documentation check that runs an integration command': [
    {
      'package.json': script(
        'docs:check',
        `${REPOSITORY['package.json'].scripts['docs:check']} && pnpm test:integration`,
      ),
    },
    /root docs:check: leads to test:integration/,
  ],
  'another script of the hook that runs an integration command': [
    { 'package.json': script('check:trace', 'pnpm test:integration root') },
    /pre-push: leads to test:unit, test:integration/,
  ],
  'a hook that starts a runner': [
    {
      '.githooks/pre-push':
        'pnpm test:unit\nnode --test scripts/a.integration.mjs',
    },
    /pre-push: starts a test runner/,
  ],
  'a CI job of two kinds': [
    job('unit', run('Unit tests', 'pnpm test:unit', 'pnpm test:e2e')),
    /code\.yml unit: runs test:unit, test:e2e/,
  ],
  'a CI job of two kinds through a script': [
    {
      ...job('unit', run('Unit tests', 'pnpm check', 'pnpm both')),
      'package.json': script('both', 'pnpm test:integration'),
    },
    /code\.yml unit: runs test:unit, test:integration/,
  ],
  'a CI step that starts a runner': [
    job('static', run('Static checks', 'node --test test/a.integration.mjs')),
    /code\.yml static: starts a test runner/,
  ],
  'a CI job named after another kind': [
    job('extra', run('Unit tests (more)', 'pnpm test:integration root')),
    /"Unit tests \(more\)" runs test:integration/,
  ],
  'a CI job that calls another workflow': [
    job('extra', { uses: './.github/workflows/other.yml' }),
    /extra: calls another workflow/,
  ],
  'a shell script that runs tests beside a job': [
    { 'scripts/services.sh': 'pnpm test:integration' },
    /services\.sh: leads to test:integration/,
  ],
  'a composite action that runs tests': [
    { '.github/actions/setup/action.yml': 'run: node --test a.mjs' },
    /action\.yml: starts a test runner/,
  ],
  'a program that starts a runner': [
    { 'scripts/other.mjs': "spawnSync('node', ['--test', 'a.mjs'])" },
    /other\.mjs: starts a test runner/,
  ],
  'a test renamed to a static check': [
    { 'packages/a/test/b.check.mjs': '' },
    /b\.check\.mjs: not one of the static checks/,
  ],
  'a static check that tests code, through a helper': [
    {
      [CHECKS[2]]: "import './records.mjs';",
      'work/test/records.mjs': "import a from '../../packages/a/src/a.mjs';",
    },
    /work\.check\.mjs: tests code: it imports packages\/a\/src\/a\.mjs/,
  ],
  'a static check the documentation checks leave out': [
    {
      'package.json': script(
        'docs:check',
        `node --test ${CHECKS.slice(1).join(' ')}`,
      ),
    },
    /docs:check: does not run every static check/,
  ],
  'a test file no script runs': [
    { 'packages/a/other/b.test.mjs': '' },
    /b\.test\.mjs: no script of its kind runs it/,
  ],
  'a file that defines tests under another name': [
    {
      'packages/a/src/b.mjs': "import { test } from 'node:test';\ntest('b');",
    },
    /b\.mjs: defines tests and is not named after a kind/,
  ],
  'unit tests beside lint in the hook': [
    { '.githooks/pre-push': 'turbo typecheck lint test:unit' },
    /pre-push: runs unit tests beside other tasks/,
  ],
  'unit tests beside lint in pnpm check': [
    { 'package.json': script('check', 'turbo run lint test:unit') },
    /check: runs unit tests beside other tasks/,
  ],
  'a unit that the rest leaves out and no group names': [
    job('integration', {
      strategy: {
        matrix: {
          include: [
            { filters: '--filter=@offscreen/a' },
            {
              filters:
                '--filter=!@offscreen/a --filter=!@offscreen/web --filter=!@offscreen/lost',
            },
          ],
        },
      },
    }),
    /CI integration groups: the rest leaves out .*@offscreen\/lost/,
  ],
};
for (const [departure, [edits, expected]] of Object.entries(DEPARTURES))
  test(`refused: ${departure}`, () => {
    assert.match(problems(edits).join('\n'), expected);
  });
