import assert from 'node:assert/strict';
import { test } from 'vitest';
import { toErasureChoreReport } from './erasure-report.mapper.js';

test.each([
  { count: 0, late: false },
  { count: 3, late: true },
])(
  'WRK-113: a run with $count late accounts reports three numbers alone, and late $late',
  ({ count, late }) => {
    assert.deepEqual(
      toErasureChoreReport({
        erased: 4,
        unfinished: 5,
        overdue: { count, oldestAgeSeconds: 9 },
      }),
      { counts: { erased: 4, unfinished: 5, overdue: count }, late },
    );
  },
);
