import assert from 'node:assert/strict';
import { test } from 'vitest';
import { changesCi, jobsFor, reachedBy } from './ci-scope.ts';

const before = {
  '@offscreen/usage#test:integration': 'a',
  '@offscreen/cache#test:integration': 'b',
  '@offscreen/web#test:e2e': 'c',
};

test('a suite with the same inputs as on the base is not reached', () => {
  assert.deepEqual(reachedBy(before, before), []);
});

test('a suite with other inputs, and one the base does not have, is reached', () => {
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

test('without anything to compare with, every suite is reached', () => {
  assert.deepEqual(reachedBy({}, before), Object.keys(before));
});

test.each([
  ['.github/workflows/docs.yml', true],
  ['.github/actions/setup/action.yml', true],
  ['turbo.json', true],
  ['scripts/repo-tools/ci-scope.ts', true],
  ['.github/pull_request_template.md', false],
  ['.github/ISSUE_TEMPLATE/work-item.md', false],
  ['packages/foundation/cache/turbo.json', false],
  ['scripts/repo-tools/ci-scope.test.ts', false],
  ['docs/.github/workflows/docs.yml', false],
])('a change of %s starts everything: %s', (file, all) => {
  assert.equal(changesCi(`README.md\n${file}\n`), all);
});

test('each job runs only the units that are reached, and a new unit is never left out', () => {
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

test('the suites with a job of their own each start theirs', () => {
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

test('a suite that no job runs is refused', () => {
  assert.throws(() => jobsFor(['@offscreen/api#test:e2e']), /no CI job/u);
});
