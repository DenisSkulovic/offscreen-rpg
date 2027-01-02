import { expect, test } from 'vitest';

import { playOpenHalf } from '../fixtures/open-half.js';

// The CI run over the first half of the open cases: a process with a Temporal server.
test(
  'EVL-24 EVL-27 EVL-28 EVL-30 EVL-32 EVL-34 EVL-37 EVL-49 EVL-50 EVL-52 EVL-64 the first half of the open cases is played and judged three times, whatever the shell holds',
  { timeout: 30_000 },
  () => {
    const { told, expected } = playOpenHalf(0);

    expect(told).toStrictEqual(expected);
  },
);
