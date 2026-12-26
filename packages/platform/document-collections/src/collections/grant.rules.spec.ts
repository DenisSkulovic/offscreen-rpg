import { expect, test } from 'vitest';
import { decideRoleChange, GRANT_KINDS, isLastOwner } from './grant.rules.js';

test.each([
  { held: undefined, given: 'reader', outcome: 'grant-added' },
  { held: 'reader', given: 'editor', outcome: 'grant-role-changed' },
  { held: 'owner', given: 'reader', outcome: 'grant-role-changed' },
  { held: 'owner', given: 'owner', outcome: 'grant-unchanged' },
  { held: 'editor', given: 'editor', outcome: 'grant-unchanged' },
  { held: 'reader', given: 'reader', outcome: 'grant-unchanged' },
] as const)(
  'DC-3 giving $given to an account that holds $held is $outcome',
  ({ held, given, outcome }) => {
    expect(decideRoleChange(held, given)).toBe(outcome);
  },
);

test('DC-3 DC-4 a membership receipt records one of four outcomes', () => {
  expect([...GRANT_KINDS].sort()).toStrictEqual([
    'grant-added',
    'grant-revoked',
    'grant-role-changed',
    'grant-unchanged',
  ]);
});

test.each([
  { owners: 0, last: true },
  { owners: 1, last: true },
  { owners: 2, last: false },
])(
  'DC-7 whether one of $owners owners is the last is $last',
  ({ owners, last }) => {
    expect(isLastOwner(owners)).toBe(last);
  },
);

// (not built)
test.todo(
  'DC-167 an administrator gives a collection a new Owner, also one without any, and nothing else changes',
);

// (not built)
test.todo(
  'DC-168 a collection with other members stays without an Owner when the account of its only one is deleted, and nobody inherits it',
);
