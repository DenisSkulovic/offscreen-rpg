import assert from 'node:assert/strict';
import { test } from 'vitest';
import { describeRun, isRed } from './red-main.ts';

const run = {
  name: 'Code checks',
  event: 'push',
  head_branch: 'main',
  head_sha: 'abc123',
  conclusion: 'failure',
  html_url: 'https://github.com/o/r/actions/runs/1',
};

test.each([
  ['a failed run', {}, 'newer', true],
  ['a run past its time', { conclusion: 'timed_out' }, 'newer', true],
  [
    'a run that could not start',
    { conclusion: 'startup_failure' },
    'newer',
    true,
  ],
  [
    'a cancelled run of the newest commit',
    { conclusion: 'cancelled' },
    'abc123',
    true,
  ],
  [
    'a cancelled run that a newer commit replaced',
    { conclusion: 'cancelled' },
    'newer',
    false,
  ],
  ['a successful run', { conclusion: 'success' }, 'abc123', false],
  [
    'a pull request from the main branch of a fork',
    { event: 'pull_request' },
    'abc123',
    false,
  ],
  ['another branch', { head_branch: 'change/1-x' }, 'abc123', false],
])(
  '%s: %o with %s as the newest commit is red: %s',
  (_, change, newest, red) => {
    assert.equal(isRed({ ...run, ...change }, newest), red);
  },
);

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
      '- **Integration tests (Web server)**: the pull request had not run it, so one of its inputs is probably not declared.',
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
