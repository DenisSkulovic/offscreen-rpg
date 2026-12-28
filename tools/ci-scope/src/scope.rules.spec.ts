import assert from 'node:assert/strict';
import { test } from 'vitest';
import { changesCi, jobsFor, reachedBy, toHashes } from './scope.rules.ts';

const before = {
  '@offscreen/usage#test:integration': 'a',
  '@offscreen/cache#test:integration': 'b',
  '@offscreen/web#test:e2e': 'c',
};

test('CIS-1 a suite with the same inputs as on the base is not reached', () => {
  assert.deepEqual(reachedBy(before, before), []);
});

test('CIS-1 a suite with other inputs, and one the base does not have, is reached', () => {
  const after = {
    ...before,
    '@offscreen/usage#test:integration': 'other',
    '@offscreen/new#test:integration': 'd',
  };
  assert.deepEqual(reachedBy(before, after), [
    '@offscreen/usage#test:integration',
    '@offscreen/new#test:integration',
  ]);
});

test('CIS-1 without anything to compare with, every suite is reached', () => {
  assert.deepEqual(reachedBy({}, before), Object.keys(before));
});

test.each([
  ['.github/workflows/docs.yml', true],
  ['.github/actions/setup/action.yml', true],
  ['turbo.json', true],
  ['tools/ci-scope/src/cli.ts', true],
  ['tools/ci-scope/package.json', true],
  ['.github/pull_request_template.md', false],
  ['.github/ISSUE_TEMPLATE/work-item.md', false],
  ['packages/foundation/cache/turbo.json', false],
  ['tools/ci-scope/src/scope.rules.spec.ts', false],
  ['tools/ci-scope/README.md', false],
  ['docs/.github/workflows/docs.yml', false],
])('CIS-2 a change of %s starts everything: %s', (file, all) => {
  assert.equal(changesCi(`README.md\n${file}\n`), all);
});

test('CIS-4 CIS-5 each job runs only the units that are reached, and a new unit is never left out', () => {
  const jobs = jobsFor([
    '@offscreen/usage#test:integration',
    '@offscreen/billing#test:integration',
    '@offscreen/new#test:integration',
    '@offscreen/web#test:integration',
  ]);
  assert.deepEqual(jobs, {
    integration: [
      {
        units: 'documents, commerce and models',
        filters: '--filter=@offscreen/usage --filter=@offscreen/billing',
        browser: false,
      },
      {
        units: 'Web server',
        filters: '--filter=@offscreen/web',
        browser: true,
      },
      {
        units: 'all other units',
        filters: '--filter=@offscreen/new',
        browser: false,
      },
    ],
    infrastructure: false,
    tools: false,
    components: false,
    journeys: [],
  });
});

test('CIS-4 the suites with a job of their own each start theirs', () => {
  const jobs = jobsFor([
    '//#test:integration:infra',
    '//#test:integration:tools',
    '@offscreen/design-system#test:integration',
    '@offscreen/web#test:e2e',
    '//#test:e2e:root',
  ]);
  assert.deepEqual(jobs, {
    integration: [],
    infrastructure: true,
    tools: true,
    components: true,
    journeys: ['application', 'local Admin'],
  });
});

test('CIS-4 a suite that no job runs is refused', () => {
  assert.throws(() => jobsFor(['@offscreen/api#test:e2e']), /no CI job/u);
});

test('CIS-1 only suites that a unit really has are compared', () => {
  assert.deepEqual(
    toHashes([
      { taskId: 'a#test:e2e', task: 'test:e2e', command: 'x', hash: '1' },
      { taskId: 'a#build', task: 'build', command: 'x', hash: '2' },
      {
        taskId: 'b#test:e2e',
        task: 'test:e2e',
        command: '<NONEXISTENT>',
        hash: '3',
      },
    ]),
    { 'a#test:e2e': '1' },
  );
});
