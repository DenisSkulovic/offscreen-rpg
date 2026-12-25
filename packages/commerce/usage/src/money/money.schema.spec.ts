import { expect, test } from 'vitest';
import { micro } from './money.schema.js';

test.each([
  { amount: 0n, accepted: true },
  { amount: 9_223_372_036_854_775_807n, accepted: true },
  { amount: -1n, accepted: false },
  { amount: 9_223_372_036_854_775_808n, accepted: false },
])(
  'USG-265 whether $amount micro-USD is accepted: $accepted',
  ({ amount, accepted }) => {
    expect(micro.safeParse(amount).success).toBe(accepted);
  },
);

test.each([
  { kind: 'a floating-point number', amount: 1 },
  { kind: 'a text', amount: '1' },
])('USG-41 USG-265 $kind is no amount of micro-USD', ({ amount }) => {
  expect(micro.safeParse(amount).success).toBe(false);
});
