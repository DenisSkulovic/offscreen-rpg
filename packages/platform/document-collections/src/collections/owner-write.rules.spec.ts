import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decideOwnerReplay } from './owner-write.rules.js';

const receipt = {
  digest: 'd1',
  resultKind: 'grant-added',
  resultEdition: null,
} as const;

test('DC-30 a receipt replays for the same digest and a result kind of the same action', () => {
  assert.deepEqual(decideOwnerReplay(receipt, 'd1', ['grant-added']), {
    kind: 'grant-added',
    replayed: true,
  });
});

test('DC-30 another digest, or a receipt of another action, is operation-conflict', () => {
  for (const [digest, kinds] of [
    ['d2', ['grant-added']],
    ['d1', ['collection-retired', 'unchanged']],
    ['d1', []],
  ] as const) {
    assert.deepEqual(decideOwnerReplay(receipt, digest, kinds), {
      kind: 'operation-conflict',
    });
  }
});
