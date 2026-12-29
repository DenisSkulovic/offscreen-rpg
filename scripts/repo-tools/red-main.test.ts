import assert from 'node:assert/strict';
import { test } from 'vitest';
import { describeIssue, describeRun, isRed } from './red-main.ts';

const run = {
  name: 'Code checks',
  event: 'push',
  head_branch: 'main',
  head_sha: 'abc123',
  conclusion: 'failure',
  html_url: 'https://github.com/o/r/actions/runs/1',
};

test.each([
  ['a failed run', {}, ['Unit tests'], true],
  ['a run that could not start', { conclusion: 'startup_failure' }, [], true],
  [
    'a job stopped at its time limit',
    { conclusion: 'cancelled' },
    ['structure'],
    true,
  ],
  ['a run that a newer push replaced', { conclusion: 'cancelled' }, [], false],
  ['a successful run', { conclusion: 'success' }, [], false],
  [
    'a pull request from the main branch of a fork',
    { event: 'pull_request' },
    ['Unit tests'],
    false,
  ],
  ['another branch', { head_branch: 'change/1-x' }, ['Unit tests'], false],
])('%s: %o with failed jobs %o is red: %s', (_, change, failed, red) => {
  assert.equal(isRed({ ...run, ...change }, failed), red);
});

test('the text names the run, the commit and each failed job, and which the pull request had not run', () => {
  const text = describeRun(
    run,
    ['Unit tests', 'Integration tests (Web server)'],
    ['Unit tests'],
  );
  assert.equal(
    text,
    [
      '[Code checks](https://github.com/o/r/actions/runs/1) is red on `main` at abc123.',
      '',
      '- **Unit tests**',
      '- **Integration tests (Web server)**: the pull request had not run it. Either one of its inputs is not declared, or a test failed by chance: read its log.',
    ].join('\n'),
  );
});

test('without a known pull request, nothing is said about what it ran', () => {
  assert.doesNotMatch(
    describeRun(run, ['Unit tests'], undefined),
    /pull request/u,
  );
});

test('a run without a failed job says so', () => {
  assert.match(describeRun(run, [], []), /No job reported a failure/u);
});

test('the issue is a bug of the platform, and its title says what will be true', () => {
  assert.deepEqual(describeIssue(run, 'text'), {
    title: 'Code checks: main is green again',
    type: 'Bug',
    labels: ['platform'],
    body: 'text',
  });
});
