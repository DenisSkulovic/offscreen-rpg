import { expect, test } from 'vitest';
import { decideCreationReplay } from './root-claim.rules.js';

const existing = { id: 'c1', digest: 'd1' };

test('DC-30 a repeated creation returns the stored root for the same input', () => {
  expect(decideCreationReplay(existing, 'd1')).toStrictEqual({
    kind: 'created',
    collectionId: 'c1',
    replayed: true,
  });
});

test('DC-105 a repeated creation with another input is an operation conflict', () => {
  expect(decideCreationReplay(existing, 'd2')).toStrictEqual({
    kind: 'operation_conflict',
  });
});
