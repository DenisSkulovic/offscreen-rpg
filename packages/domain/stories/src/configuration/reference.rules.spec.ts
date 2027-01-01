import assert from 'node:assert/strict';
import { test } from 'vitest';
import { nameReferences } from './reference.rules.js';

test('STY-16 STY-21 references come back in request order, each under a name that no other has', () => {
  const admitted = new Map([
    ['b', { edition: 1, title: 'Bell' }],
    ['a', { edition: 7, title: 'Bell' }],
  ]);
  assert.deepEqual(nameReferences(['b', 'a'], admitted), [
    { collectionId: 'b', edition: 1, alias: 'bell' },
    { collectionId: 'a', edition: 7, alias: 'bell-2' },
  ]);
});

test('STY-16 a reference that was not admitted is never given an edition', () => {
  assert.throws(() => nameReferences(['a'], new Map()), {
    message: 'a reference was not admitted',
  });
});
