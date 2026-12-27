import { expect, test } from 'vitest';
import { isHistoryCursor } from './history.rules.js';

test.each([
  { cursor: undefined, valid: true },
  { cursor: 1, valid: true },
  { cursor: 0, valid: false },
  { cursor: -1, valid: false },
  { cursor: 1.5, valid: false },
  { cursor: Number.NaN, valid: false },
])(
  'DC-42 whether $cursor is a position in a history is $valid',
  ({ cursor, valid }) => {
    expect(isHistoryCursor(cursor)).toBe(valid);
  },
);
