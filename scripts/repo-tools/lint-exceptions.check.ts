// Static check of code-quality.md, "Lint": an exception from a lint rule covers the next line and names
// its rule. Oxlint obeys the comments below before any rule can report them, so a search refuses them.
import { spawnSync } from 'node:child_process';

import { expect, test } from 'vitest';

/** A comment in Oxlint's own spelling, or an ESLint one that covers more than the next line. */
const HIDDEN = String.raw`(//|/\*)\s*(oxlint-|eslint-(disable|enable)(\s|\*|$)|eslint-disable-line)`;

test('no comment switches lint off beyond the next line', () => {
  const { status, stdout, stderr } = spawnSync(
    'git',
    [
      'grep',
      '--untracked',
      '-nIE',
      HIDDEN,
      '--',
      '*.[jt]s',
      '*.[jt]sx',
      '*.[cm][jt]s',
      // Records of work, not code that anything runs.
      ':!work',
    ],
    { encoding: 'utf8' },
  );

  expect({ stdout, stderr }).toEqual({ stdout: '', stderr: '' });
  // 1 is "nothing found".
  expect(status).toBe(1);
});
