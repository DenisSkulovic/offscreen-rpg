import assert from 'node:assert/strict';
import test from 'node:test';

import { createDisabledStore, createFakeStore } from '../../../src/core/index.js';

test('createFakeStore: oversize write is skipped and does not become a hit', async () => {
  const clock = () => 1_000;
  const store = createFakeStore(clock);
  const key = 'big';
  const oversize = new Uint8Array(1_048_577);

  const write = await store.set(key, {
    bytes: oversize,
    observedAtMs: 100,
    expiresAtMs: 9_000,
  });
  assert.equal(write.kind, 'skipped');
  if (write.kind === 'skipped') {
    assert.equal(write.reason, 'oversize');
  }

  const lookup = await store.get(key);
  assert.equal(lookup.kind, 'miss');
});

test('createDisabledStore: get and set always bypass with reason disabled', async () => {
  const store = createDisabledStore();
  const get = await store.get('any');
  assert.deepEqual(get, { kind: 'bypass', reason: 'disabled' });

  const set = await store.set('any', {
    bytes: new Uint8Array([0]),
    observedAtMs: 1,
    expiresAtMs: 9_999,
  });
  assert.deepEqual(set, { kind: 'bypass', reason: 'disabled' });
});
