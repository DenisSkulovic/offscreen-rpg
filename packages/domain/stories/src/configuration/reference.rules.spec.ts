import assert from 'node:assert/strict';
import { test } from 'node:test';
import { assignAliases, splitReferences } from './reference.rules.js';

const carried = new Map([
  ['b', { edition: 1, alias: 'bell' }],
  ['d', { edition: 4, alias: 'dune' }],
]);

test('STY-19 STY-21 only the same collection at the same edition is carried, and the rest are admitted in collection-id order', () => {
  const { kept, fresh } = splitReferences(
    [
      { collectionId: 'd', edition: 5 },
      { collectionId: 'c', edition: 1 },
      { collectionId: 'b', edition: 1 },
      { collectionId: 'a', edition: 'current' },
    ],
    carried,
  );
  assert.deepEqual(
    [...kept.values()],
    [{ collectionId: 'b', edition: 1, alias: 'bell' }],
  );
  assert.deepEqual(
    fresh.map((ref) => ref.collectionId),
    ['a', 'c', 'd'],
  );
});

test('STY-16 STY-21 references come back in request order, and a new alias avoids every carried one', () => {
  const requested = [
    { collectionId: 'a', edition: 'current' },
    { collectionId: 'b', edition: 1 },
    { collectionId: 'c', edition: 2 },
  ] as const;
  const kept = new Map([
    ['b', { collectionId: 'b', edition: 1, alias: 'bell' }],
  ]);
  const admitted = new Map([
    ['a', { edition: 7, title: 'Bell' }],
    ['c', { edition: 2, title: 'Bell' }],
  ]);
  assert.deepEqual(assignAliases(requested, kept, admitted), [
    { collectionId: 'a', edition: 7, alias: 'bell-2' },
    { collectionId: 'b', edition: 1, alias: 'bell' },
    { collectionId: 'c', edition: 2, alias: 'bell-3' },
  ]);
});

test('STY-45 a new reference that was not admitted is never given an edition', () => {
  assert.throws(
    () =>
      assignAliases([{ collectionId: 'a', edition: 1 }], new Map(), new Map()),
    { message: 'a fresh reference was not admitted' },
  );
});
