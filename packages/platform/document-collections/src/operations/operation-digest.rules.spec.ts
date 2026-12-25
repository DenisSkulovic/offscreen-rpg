import { expect, test } from 'vitest';
import { canonicalDigest } from './operation-digest.rules.js';

const alice = { userId: 'alice' };
const grant = { userId: 'bob', role: 'editor' };

test('DC-30 the digest of an input is the same in any key order and without its undefined members', () => {
  const digest = canonicalDigest('set-grant-role', alice, grant);

  const again = canonicalDigest('set-grant-role', alice, {
    role: 'editor',
    extra: undefined,
    userId: 'bob',
  });

  expect(digest).toMatch(/^[0-9a-f]{64}$/);
  expect(again).toBe(digest);
});

test.each([
  { name: 'action', action: 'revoke-grant', actor: alice, input: grant },
  {
    name: 'actor',
    action: 'set-grant-role',
    actor: { userId: 'carol' },
    input: grant,
  },
  {
    name: 'value',
    action: 'set-grant-role',
    actor: alice,
    input: { ...grant, role: 'reader' },
  },
] as const)(
  'DC-30 DC-105 another $name gives another digest',
  ({ action, actor, input }) => {
    expect(canonicalDigest(action, actor, input)).not.toBe(
      canonicalDigest('set-grant-role', alice, grant),
    );
  },
);

test.each([
  { name: 'order', one: ['a', 'b'], other: ['b', 'a'] },
  { name: 'nested value', one: [{ a: 1 }], other: [{ a: 2 }] },
  { name: 'length', one: [null], other: [] },
])(
  'DC-30 DC-105 lists of another $name have different digests',
  ({ one, other }) => {
    expect(canonicalDigest('edit-batch', alice, { changes: one })).not.toBe(
      canonicalDigest('edit-batch', alice, { changes: other }),
    );
  },
);

test.each([
  {
    name: 'an undefined input',
    input: undefined,
    message: /Digest input is undefined/,
  },
  {
    name: 'a list with an undefined item',
    input: [undefined],
    message: /holds undefined/,
  },
])('DC-30 $name is refused and not hashed', ({ input, message }) => {
  expect(() => canonicalDigest('revoke-grant', alice, input)).toThrow(message);
});
