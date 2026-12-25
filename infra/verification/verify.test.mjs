// The source suite of `pnpm infra:verify`: which files it runs, with what, and how it reads the answer.
import assert from 'node:assert/strict';
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { test } from 'vitest';

import { REPO_ROOT, runSourceVerification } from './verify.mjs';

/** Vitest's report of three passing cases and one planned case, with `last` as one more case. */
const report = (...last) =>
  [
    'TAP version 13',
    `1..${4 + last.length}`,
    'ok 1 - a.test.mjs > one # time=1.18ms',
    'ok 2 - a.test.mjs > two # time=0.40ms',
    'ok 3 - a.test.mjs > planned # TODO',
    'ok 4 - a.test.mjs > three # time=0.58ms',
    ...last,
  ].join('\n');
const verify = (answer) => {
  const asked = [];
  const result = runSourceVerification({
    assertHelmAvailable: () => 'v3',
    run: (command, args) => {
      asked.push(args);
      return { status: 0, signal: null, stdout: '', stderr: '', ...answer };
    },
  });
  return { ...result, asked };
};

test('every group has files that exist, and Vitest runs them', () => {
  const { suites, asked } = verify({ stdout: report() });

  for (const { id, files } of suites) {
    assert.ok(files.length > 0, id);
    // Vitest passes over a named file that is gone.
    assert.deepEqual(
      files.filter((file) => !existsSync(resolve(REPO_ROOT, file))),
      [],
    );
  }
  assert.equal(asked.length, suites.length);
  for (const [at, args] of asked.entries()) {
    assert.match(args[0], /vitest\.mjs$/u);
    assert.deepEqual(args.slice(-suites[at].files.length), suites[at].files);
  }
});

test('a skipped case is counted apart from the ones that passed', () => {
  const { suites } = verify({ stdout: report('ok 5 - a.test.mjs > s # SKIP') });

  assert.equal(suites[0].counts.tests, 4);
  assert.equal(suites[0].counts.pass, 3);
  assert.equal(suites[0].counts.skipped, 1);
});

test('a group whose cases all pass is a pass, and a planned case is not counted', () => {
  const { exitCode, suites } = verify({ stdout: `noise\n${report()}\n` });

  assert.equal(exitCode, 0);
  assert.deepEqual(suites[0].counts, {
    tests: 3,
    pass: 3,
    fail: 0,
    skipped: 0,
    complete: true,
  });
});

for (const [name, answer] of [
  [
    'a failed case',
    { status: 1, stdout: report('not ok 5 - a.test.mjs > four # time=1.40ms') },
  ],
  ['a report that ends early', { stdout: report().replace('1..4', '1..5') }],
  ['no report', { stdout: 'nothing to read' }],
  ['an error outside the cases', { status: 1, stdout: report() }],
]) {
  test(`${name} fails the run`, () => {
    const { exitCode, suites } = verify(answer);

    assert.equal(exitCode, 1);
    assert.equal(suites[0].status, 'FAIL');
  });
}
