import { expect, test } from 'vitest';
import { setFreezeInput, userInput } from './account.schema.js';

function makeInput(changes: Record<string, unknown> = {}) {
  return {
    changeId: '00000000-0000-4000-8000-000000000002',
    accountId: '00000000-0000-4000-8000-000000000001',
    frozen: true,
    expectedVersion: null,
    operatorId: 'operator',
    reason: 'why',
    ...changes,
  };
}

test.each([
  { of: 'an account against no version', change: {} },
  { of: 'the platform', change: { accountId: null } },
  { of: 'an account against version 1', change: { expectedVersion: 1 } },
  { of: 'an account that ends its freeze', change: { frozen: false } },
])('USG-69 a freeze change of $of is accepted', ({ change }) => {
  expect(setFreezeInput.safeParse(makeInput(change)).success).toBe(true);
});

test.each([
  { fault: 'no word on whose freeze it is', change: { accountId: undefined } },
  { fault: 'no word on the version', change: { expectedVersion: undefined } },
  { fault: 'version 0', change: { expectedVersion: 0 } },
  { fault: 'a version that is not whole', change: { expectedVersion: 1.5 } },
  { fault: 'no word on the state', change: { frozen: undefined } },
  { fault: 'a field that nothing reads', change: { note: 'more' } },
])('USG-69 a freeze change with $fault is refused', ({ change }) => {
  expect(setFreezeInput.safeParse(makeInput(change)).success).toBe(false);
});

test('USG-46 a freeze change whose identity is not a UUID is refused', () => {
  const change = makeInput({ changeId: 'change-1' });

  expect(setFreezeInput.safeParse(change).success).toBe(false);
});

test.each([
  { fault: 'no operator', change: { operatorId: '' } },
  { fault: 'a long operator', change: { operatorId: 'o'.repeat(257) } },
  { fault: 'no reason', change: { reason: '' } },
  { fault: 'a long reason', change: { reason: 'r'.repeat(1025) } },
])('USG-263 a freeze change with $fault is refused', ({ change }) => {
  expect(setFreezeInput.safeParse(makeInput(change)).success).toBe(false);
});

test.each([
  { bytes: 0, user: '', accepted: false },
  { bytes: 256, user: 'u'.repeat(256), accepted: true },
  { bytes: 257, user: 'u'.repeat(257), accepted: false },
])(
  'USG-46 whether a user of $bytes bytes is accepted: $accepted',
  ({ user, accepted }) => {
    expect(userInput.safeParse(user).success).toBe(accepted);
  },
);
