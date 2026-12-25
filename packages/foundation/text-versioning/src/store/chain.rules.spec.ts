import assert from 'node:assert/strict';
import { test } from 'vitest';
import { decideChain, keepsDelta } from './chain.rules.js';
import type { ChainRow, PreparedText, StoredBase } from './store.types.js';

const item = (deltaBytes: number, fullBytes?: number): PreparedText => ({
  text: 't',
  digest: 'target',
  byteLength: 1_000,
  base: {
    id: 'base',
    digest: 'base-digest',
    delta: { encoding: 'zstd-delta', payload: Buffer.alloc(deltaBytes) },
  },
  ...(fullBytes === undefined
    ? {}
    : { full: { encoding: 'zstd', payload: Buffer.alloc(fullBytes) } }),
});
const base = (facts: Partial<StoredBase> = {}): StoredBase => ({
  digest: 'base-digest',
  depth: 0,
  chainBytes: 0,
  liveDependents: 0,
  ...facts,
});

test('TV-29 TV-61 a delta is kept only against a live base with the prepared digest', () => {
  assert.equal(keepsDelta(item(10), base()), true);
  assert.equal(keepsDelta(item(10), undefined), false);
  assert.equal(keepsDelta(item(10), base({ digest: 'other' })), false);
  assert.equal(
    keepsDelta({ text: 't', digest: 'target', byteLength: 1 }, base()),
    false,
  );
});

test('TV-29 TV-61 TV-62 a delta the chain policy does not admit is not kept', () => {
  assert.equal(keepsDelta(item(10), base({ depth: 32 })), false);
  assert.equal(keepsDelta(item(10), base({ liveDependents: 16 })), false);
  assert.equal(keepsDelta(item(10), base({ chainBytes: 1_991 })), false);
  // Not under a quarter of the text: kept only if smaller than the full frame.
  assert.equal(keepsDelta(item(300, 301), base()), true);
  assert.equal(keepsDelta(item(300, 300), base()), false);
  assert.equal(keepsDelta(item(300), base()), false);
});

const row = (id: string, facts: Partial<ChainRow> = {}): ChainRow => ({
  target: 'c',
  id,
  digest: 'd',
  base_id: null,
  encoding: 'raw',
  payload: Buffer.alloc(0),
  erased_at: null,
  ...facts,
});

test('TV-31 TV-65 rows that do not end in the id are missing, an erased target is erased', () => {
  assert.equal(decideChain('c', undefined), 'missing');
  assert.equal(decideChain('c', []), 'missing');
  assert.equal(decideChain('c', [row('other')]), 'missing');
  assert.equal(
    decideChain('c', [row('c', { erased_at: '2026-01-01', base_id: 'x' })]),
    'erased',
  );
});

test('TV-31 TV-42 TV-66 a chain from a root is decoded as it came; one that still names a base is corrupt', () => {
  const chain = [row('a'), row('c', { base_id: 'a' })];
  assert.equal(decideChain('c', chain), chain);
  assert.equal(
    decideChain('c', [row('a', { base_id: 'z' }), row('c', { base_id: 'a' })]),
    'corrupt',
  );
});
