import { renameSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

import { expect, test } from 'vitest';

import {
  listCases,
  listOpenHalf,
  makeRoot,
  REPOSITORY,
  runEvaluate,
} from '../fixtures/content.js';

test('EVL-10 check accepts every committed case without any environment', () => {
  const { status, stdout, stderr } = runEvaluate(REPOSITORY, ['check']);

  expect({ status, stderr }).toStrictEqual({ status: 0, stderr: '' });
  expect(stdout).toMatch(/^(?:\S+: whole\n)+$/u);
  // Every case that there is, is in a half of the open cases that CI plays, or is held out.
  expect(stdout).toBe(
    [...listOpenHalf(0), ...listOpenHalf(1), ...listCases(true)]
      .toSorted()
      .map((name) => `${name}: whole\n`)
      .join(''),
  );
});

test('EVL-9 check names every refusal of every case and fails', () => {
  const { root, cases } = makeRoot(['bell', 'lamp', 'tower']);
  rmSync(join(cases, 'bell/answers/meets.json'));
  writeFileSync(join(cases, 'bell/notes.txt'), 'Later.');
  writeFileSync(join(cases, 'tower/case.json'), '{');

  const result = runEvaluate(root, ['check']);

  expect(result).toStrictEqual({
    status: 1,
    stdout: 'lamp: whole\n',
    stderr: [
      'bell: answers/meets.json: is missing\n',
      'bell: notes.txt: is no file of a case\n',
      'tower: case.json: is no JSON\n',
    ].join(''),
  });
});

test('EVL-1 a symbolic link is refused as a case, as a file and as a folder of one', () => {
  const { root, cases } = makeRoot(['lamp']);
  const outside = join(root, 'outside.json');
  renameSync(join(cases, 'lamp/case.json'), outside);
  symlinkSync(outside, join(cases, 'lamp/case.json'));
  symlinkSync(root, join(cases, 'lamp/library'));
  symlinkSync(join(cases, 'lamp'), join(cases, 'tower'));

  const result = runEvaluate(root, ['check']);

  expect(result).toStrictEqual({
    status: 1,
    stdout: '',
    stderr: [
      'lamp: case.json: is a link, or no regular file\n',
      'lamp: library: is a link, or no regular file\n',
      'tower: is no folder\n',
    ].join(''),
  });
});

test('EVL-27 EVL-42 a command line that asks for a live model is refused', () => {
  const result = runEvaluate(REPOSITORY, ['--live']);

  expect(result).toStrictEqual({
    status: 1,
    stdout: '',
    stderr:
      'Usage: pnpm evaluate check, or pnpm evaluate [--case <key>]... [--held-out] [--trials <n>] [--out <file>], or pnpm evaluate --replay [--case <key>]... [--held-out] [--out <file>]\n',
  });
});

test('EVL-10 check fails where there are no cases to read', () => {
  const { root } = makeRoot([]);

  const result = runEvaluate(root, ['check']);

  expect(result.status).toBe(1);
  expect(result.stderr).toContain('storyteller-evaluation/cases');
});
