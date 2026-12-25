import { expect, test } from 'vitest';
import { decideOwnerReplay } from './owner-write.rules.js';

const receipt = {
  digest: 'd1',
  resultKind: 'grant-added',
  resultEdition: null,
} as const;

test('DC-30 a receipt replays for the same digest and a result of the same action', () => {
  expect(decideOwnerReplay(receipt, 'd1', ['grant-added'])).toStrictEqual({
    kind: 'grant-added',
    replayed: true,
  });
});

test.each([
  { name: 'another input', digest: 'd2', kinds: ['grant-added'] },
  {
    name: 'another action',
    digest: 'd1',
    kinds: ['collection-retired', 'unchanged'],
  },
  { name: 'no known result', digest: 'd1', kinds: [] },
] as const)(
  'DC-30 DC-105 a receipt asked for with $name is an operation conflict',
  ({ digest, kinds }) => {
    expect(decideOwnerReplay(receipt, digest, kinds)).toStrictEqual({
      kind: 'operation_conflict',
    });
  },
);
