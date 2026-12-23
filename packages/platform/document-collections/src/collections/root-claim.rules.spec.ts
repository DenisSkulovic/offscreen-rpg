import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideCreationReplay } from './root-claim.rules.js';

test('DC-30 a repeated creation returns the stored root for the same input and conflicts for another', () => {
  const existing = { id: 'c1', digest: 'd1' };
  assert.deepEqual(decideCreationReplay(existing, 'd1'), {
    kind: 'created',
    collectionId: 'c1',
    replayed: true,
  });
  assert.deepEqual(decideCreationReplay(existing, 'd2'), {
    kind: 'operation-conflict',
  });
});
