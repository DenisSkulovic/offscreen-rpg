import assert from 'node:assert/strict';
import test from 'node:test';

import { createWeightedLru } from '../../../src/memory/index.js';
import { createWeightedLruHandle } from '../../../src/memory/weighted-lru.js';

const OVERHEAD = 128;

test('createWeightedLru: mutation isolation via copy on get and set', () => {
  const lru = createWeightedLru<TagBuffer>({
    maxBytes: 10_000,
    maxEntries: 100,
    weight: (v) => v.data.length,
    copy: (v) => ({ data: [...v.data], tag: v.tag }),
  });

  const original = { data: [1, 2, 3], tag: 'a' };
  assert.equal(lru.set('k', original), true);
  original.data.push(99);

  const hit = lru.get('k');
  assert.ok(hit !== undefined);
  if (hit === undefined) {
    throw new Error('expected hit');
  }
  assert.deepEqual(hit.data, [1, 2, 3]);
  hit.data.push(100);

  const again = lru.get('k');
  assert.ok(again !== undefined);
  if (again === undefined) {
    throw new Error('expected second hit');
  }
  assert.deepEqual(again.data, [1, 2, 3]);
});

test('createWeightedLru: evicts least-recently-used entries for bytes and count', () => {
  const unitCost = OVERHEAD + 2;
  const lru = createWeightedLru<string>({
    maxBytes: unitCost * 2,
    maxEntries: 10,
    weight: (v) => v.length,
    copy: (v) => v,
  });

  assert.equal(lru.set('a', 'aa'), true);
  assert.equal(lru.set('b', 'bb'), true);
  assert.equal(lru.set('c', 'cc'), true);

  assert.equal(lru.get('a'), undefined);
  assert.equal(lru.get('b'), 'bb');
  assert.equal(lru.get('c'), 'cc');
});

test('createWeightedLru: invalid weight rejects without evicting neighbors', () => {
  const lru = createWeightedLru<{ w: number }>({
    maxBytes: 10_000,
    maxEntries: 10,
    weight: (v) => v.w,
    copy: (v) => ({ w: v.w }),
  });

  assert.equal(lru.set('keep', { w: 10 }), true);
  assert.equal(lru.set('bad', { w: 1.5 as unknown as number }), false);
  assert.equal(lru.get('keep')?.w, 10);
});

test('createWeightedLru: remove clear and reinsert keep byte accounting correct', () => {
  const unitCost = OVERHEAD + 4;
  const lru = createWeightedLru<string>({
    maxBytes: unitCost * 3,
    maxEntries: 10,
    weight: (v) => v.length,
    copy: (v) => v,
  });

  assert.equal(lru.set('a', 'aaaa'), true);
  assert.equal(lru.set('b', 'bbbb'), true);
  lru.delete('a');
  assert.equal(lru.get('a'), undefined);
  assert.equal(lru.set('c', 'cccc'), true);

  lru.clear();
  assert.equal(lru.set('fresh', 'zzzz'), true);
  assert.equal(lru.get('fresh'), 'zzzz');
  assert.equal(lru.get('b'), undefined);
});

test('createWeightedLru: zero payload weight is admitted with overhead only', () => {
  const lru = createWeightedLru<Uint8Array>({
    maxBytes: OVERHEAD * 2,
    maxEntries: 4,
    weight: (v) => v.length,
    copy: (v) => new Uint8Array(v),
  });

  assert.equal(lru.set('empty', new Uint8Array(0)), true);
  assert.equal(lru.set('also', new Uint8Array(0)), true);
  assert.deepEqual(lru.get('empty'), new Uint8Array(0));
  assert.equal(lru.set('third', new Uint8Array(0)), true);
  assert.equal(lru.get('also'), undefined);
});

test('createWeightedLruHandle: oversized replacement preserves entry and neighbors', () => {
  const unitCost = OVERHEAD + 2;
  const lru = createWeightedLruHandle<string>({
    maxBytes: unitCost * 2,
    maxEntries: 4,
    weight: (v) => v.length,
    copy: (v) => v,
  });

  assert.equal(lru.set('a', 'aa'), true);
  assert.equal(lru.set('b', 'bb'), true);

  const oversizedCost = unitCost * 2 + 1;
  assert.equal(lru.set('a', 'x'.repeat(oversizedCost - OVERHEAD)), false);
  assert.equal(lru.get('a'), 'aa');
  assert.equal(lru.get('b'), 'bb');
});

test('createWeightedLruHandle: get promotes recency but peek does not', () => {
  const unitCost = OVERHEAD + 2;
  const lru = createWeightedLruHandle<string>({
    maxBytes: unitCost * 2,
    maxEntries: 4,
    weight: (v) => v.length,
    copy: (v) => v,
  });

  assert.equal(lru.set('a', 'aa'), true);
  assert.equal(lru.set('b', 'bb'), true);
  assert.equal(lru.get('a'), 'aa');
  assert.equal(lru.peek('b'), 'bb');
  assert.equal(lru.set('c', 'cc'), true);

  assert.equal(lru.get('b'), undefined);
  assert.equal(lru.get('a'), 'aa');
  assert.equal(lru.get('c'), 'cc');
});

test('createWeightedLru: replacement updates byte accounting within capacity', () => {
  const unitCost = OVERHEAD + 2;
  const lru = createWeightedLru<string>({
    maxBytes: unitCost * 3,
    maxEntries: 10,
    weight: (v) => v.length,
    copy: (v) => v,
  });

  assert.equal(lru.set('a', 'aa'), true);
  assert.equal(lru.set('b', 'bb'), true);
  assert.equal(lru.set('c', 'cc'), true);
  assert.equal(lru.set('a', 'aaaa'), true);
  assert.equal(lru.get('b'), undefined);
  assert.equal(lru.get('a'), 'aaaa');
  assert.equal(lru.get('c'), 'cc');
});

test('createWeightedLru: zero effective capacity refuses insertion', () => {
  const lru = createWeightedLru<string>({
    maxBytes: 64,
    maxEntries: 10,
    weight: (v) => v.length,
    copy: (v) => v,
  });

  assert.equal(lru.set('x', 'hi'), false);
  assert.equal(lru.get('x'), undefined);
});

type TagBuffer = { data: number[]; tag: string };