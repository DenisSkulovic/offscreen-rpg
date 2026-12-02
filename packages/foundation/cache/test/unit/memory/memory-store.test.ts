import assert from 'node:assert/strict';
import test from 'node:test';

import { createMemoryStore, createWeightedLru } from '../../../src/memory/index.js';

const OVERHEAD = 128;

function liveEntry(
  payload: string,
  observedAtMs: number,
  expiresAtMs: number,
): {
  bytes: Uint8Array;
  observedAtMs: number;
  expiresAtMs: number;
} {
  return {
    bytes: new TextEncoder().encode(payload),
    observedAtMs,
    expiresAtMs,
  };
}

type TagBuffer = { data: number[]; tag: string };

import assert from 'node:assert/strict';
import test from 'node:test';

import { createMemoryStore, createWeightedLru } from '../../../src/memory/index.js';

const OVERHEAD = 128;

function liveEntry(
  payload: string,
  observedAtMs: number,
  expiresAtMs: number,
): {
  bytes: Uint8Array;
  observedAtMs: number;
  expiresAtMs: number;
} {
  return {
    bytes: new TextEncoder().encode(payload),
    observedAtMs,
    expiresAtMs,
  };
}

type TagBuffer = { data: number[]; tag: string };

test('createMemoryStore: removes expired entries before evicting live ones on set', async () => {
  const clockMs = { now: 1_000 };
  const clock = () => clockMs.now;
  const maxBytes = OVERHEAD + 4 + OVERHEAD + 4;
  const store = createMemoryStore({ maxBytes, maxEntries: 2, clock });

  await store.set('stale', liveEntry('dead', 100, 500));
  clockMs.now = 2_000;

  const fresh1 = liveEntry('one', 1_500, 9_000);
  const write = await store.set('live', fresh1);
  assert.equal(write.kind, 'stored');

  const stale = await store.get('stale');
  assert.equal(stale.kind, 'miss');

  const live = await store.get('live');
  assert.equal(live.kind, 'hit');
});

test('createMemoryStore: admits payload that exactly fills remaining byte budget', async () => {
  const clock = () => 1_000;
  const payloadLen = 50;
  const maxBytes = OVERHEAD + payloadLen;
  const store = createMemoryStore({ maxBytes, maxEntries: 4, clock });

  const entry = liveEntry('x'.repeat(payloadLen), 100, 5_000);
  const write = await store.set('exact', entry);
  assert.equal(write.kind, 'stored');

  const hit = await store.get('exact');
  assert.equal(hit.kind, 'hit');
  if (hit.kind === 'hit') {
    assert.equal(hit.entry.bytes.length, payloadLen);
  }
});

test('createMemoryStore: many tiny entries stop at maxEntries while bytes remain', async () => {
  const clock = () => 1_000;
  const store = createMemoryStore({
    maxBytes: 100_000,
    maxEntries: 3,
    clock,
  });

  for (const key of ['k1', 'k2', 'k3']) {
    const w = await store.set(key, liveEntry('z', 100, 9_000));
    assert.equal(w.kind, 'stored');
  }

  const fourth = await store.set('k4', liveEntry('z', 100, 9_000));
  assert.equal(fourth.kind, 'stored');

  const missOld = await store.get('k1');
  assert.equal(missOld.kind, 'miss');
  const stillThere = await store.get('k3');
  assert.equal(stillThere.kind, 'hit');
});

test('createMemoryStore: oversize write is skipped and does not evict neighbors', async () => {
  const clock = () => 1_000;
  const neighborPayload = 10;
  const maxBytes = OVERHEAD + neighborPayload + 1;
  const store = createMemoryStore({ maxBytes, maxEntries: 4, clock });

  await store.set(
    'neighbor',
    liveEntry('n'.repeat(neighborPayload), 100, 9_000),
  );

  const tooBig = liveEntry('huge', 100, 9_000);
  tooBig.bytes = new Uint8Array(maxBytes - OVERHEAD + 1);
  const skipped = await store.set('big', tooBig);
  assert.equal(skipped.kind, 'skipped');
  if (skipped.kind === 'skipped') {
    assert.equal(skipped.reason, 'oversize');
  }

  const neighbor = await store.get('neighbor');
  assert.equal(neighbor.kind, 'hit');
});

test('createMemoryStore: expired set is skipped and not stored', async () => {
  const clock = () => 5_000;
  const store = createMemoryStore({ maxBytes: 4_096, maxEntries: 8, clock });

  const expired = liveEntry('late', 100, 4_000);
  const write = await store.set('expired-key', expired);
  assert.equal(write.kind, 'skipped');
  if (write.kind === 'skipped') {
    assert.equal(write.reason, 'expired');
  }

  const lookup = await store.get('expired-key');
  assert.equal(lookup.kind, 'miss');
});

test('createMemoryStore: set copies bytes so input mutation does not affect stored value', async () => {
  const clock = () => 1_000;
  const store = createMemoryStore({ maxBytes: 4_096, maxEntries: 8, clock });

  const bytes = new Uint8Array([4, 5, 6]);
  const entry = {
    bytes,
    observedAtMs: 100,
    expiresAtMs: 9_000,
  };
  await store.set('buf', entry);
  bytes[0] = 99;
  entry.bytes = new Uint8Array([7, 8, 9]);

  const hit = await store.get('buf');
  assert.equal(hit.kind, 'hit');
  if (hit.kind === 'hit') {
    assert.deepEqual([...hit.entry.bytes], [4, 5, 6]);
  }
});

test('createMemoryStore: expired get deletes entry', async () => {
  const clockMs = { now: 500 };
  const clock = () => clockMs.now;
  const store = createMemoryStore({ maxBytes: 4_096, maxEntries: 8, clock });

  await store.set('gone', liveEntry('x', 100, 1_000));
  clockMs.now = 2_000;

  const first = await store.get('gone');
  assert.equal(first.kind, 'bypass');
  if (first.kind === 'bypass') {
    assert.equal(first.reason, 'expired');
  }

  const second = await store.get('gone');
  assert.equal(second.kind, 'miss');
});

test('createMemoryStore: rejected expired read does not promote LRU recency', async () => {
  const clockMs = { now: 100 };
  const clock = () => clockMs.now;
  const unitCost = OVERHEAD + 2;
  const store = createMemoryStore({
    maxBytes: unitCost * 4,
    maxEntries: 2,
    clock,
  });

  await store.set('mid', liveEntry('md', 50, 500));
  await store.set('mr', liveEntry('mr', 50, 50_000));

  clockMs.now = 2_000;
  const expired = await store.get('mid');
  assert.equal(expired.kind, 'bypass');

  await store.set('lr', liveEntry('lr', 50, 50_000));
  const newcomer = await store.set('new', liveEntry('nw', 50, 50_000));
  assert.equal(newcomer.kind, 'stored');

  const lrStill = await store.get('lr');
  assert.equal(lrStill.kind, 'hit');
  const mrGone = await store.get('mr');
  assert.equal(mrGone.kind, 'miss');
});

test('createMemoryStore: get copies bytes so caller mutation does not affect stored value', async () => {
  const clock = () => 1_000;
  const store = createMemoryStore({ maxBytes: 4_096, maxEntries: 8, clock });

  const bytes = new Uint8Array([1, 2, 3]);
  await store.set('buf', {
    bytes,
    observedAtMs: 100,
    expiresAtMs: 9_000,
  });

  const hit = await store.get('buf');
  assert.equal(hit.kind, 'hit');
  if (hit.kind === 'hit') {
    hit.entry.bytes[0] = 99;
  }

  const again = await store.get('buf');
  assert.equal(again.kind, 'hit');
  if (again.kind === 'hit') {
    assert.deepEqual([...again.entry.bytes], [1, 2, 3]);
  }
});
