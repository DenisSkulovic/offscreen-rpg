import { readFileSync } from 'node:fs';

import { expect, test } from 'vitest';

import {
  listCases,
  makeRecordFile,
  REPOSITORY,
  runEvaluate,
  SERVICES,
  WARNING,
} from '../fixtures/content.js';

// The CI run over the held-out cases: three trials of each, to show that they can be played.
test(
  'EVL-49 EVL-52 EVL-63 EVL-64 --held-out plays and judges the held-out cases and no other, three times each',
  { timeout: 30_000 },
  () => {
    const file = makeRecordFile();
    const held = listCases(true);

    const result = runEvaluate(
      REPOSITORY,
      ['--held-out', '--out', file],
      SERVICES,
    );

    expect({ status: result.status, stderr: result.stderr }).toStrictEqual({
      status: 0,
      stderr: '',
    });
    const lines = result.stdout.split('\n').filter((line) => line !== '');
    expect(`${lines[0] ?? ''}\n`).toBe(WARNING);
    expect(lines.at(-1)).toBe(`record: ${file} (complete)`);
    expect(held).toStrictEqual([
      'held-last-page',
      'held-long-winter',
      'held-second-promise',
    ]);
    expect(lines.slice(1, -1).toSorted()).toStrictEqual(
      held
        .flatMap((name) =>
          [1, 2, 3].map((trial) => `${name} (trial ${String(trial)}): played`),
        )
        .toSorted(),
    );
    expect(JSON.parse(readFileSync(file, 'utf8'))).toMatchObject({
      plan: { cases: held, heldOut: true, trials: 3 },
      leftOut: [],
      complete: true,
      partial: false,
    });
  },
);
