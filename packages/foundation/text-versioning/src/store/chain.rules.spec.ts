import { expect, test } from 'vitest';

import { decideChain, keepsDelta } from './chain.rules.js';
import type { ChainRow, PreparedText, StoredBase } from './store.types.js';

function makeItem(deltaBytes: number, fullBytes?: number): PreparedText {
  return {
    text: 't',
    digest: 'target',
    byteLength: 1000,
    base: {
      id: 'base',
      digest: 'base-digest',
      delta: { encoding: 'zstd-delta', payload: Buffer.alloc(deltaBytes) },
    },
    ...(fullBytes === undefined
      ? {}
      : { full: { encoding: 'zstd', payload: Buffer.alloc(fullBytes) } }),
  };
}

function makeBase(changes: Partial<StoredBase> = {}): StoredBase {
  return {
    digest: 'base-digest',
    depth: 0,
    chainBytes: 0,
    liveDependents: 0,
    ...changes,
  };
}

function makeRow(id: string, changes: Partial<ChainRow> = {}): ChainRow {
  return {
    target: 'c',
    id,
    digest: 'd',
    base_id: null,
    encoding: 'raw',
    payload: Buffer.alloc(0),
    erased_at: null,
    ...changes,
  };
}

test.each([
  { against: 'a live base of the digest', base: makeBase(), kept: true },
  { against: 'no base', base: undefined, kept: false },
  {
    against: 'a base of another digest',
    base: makeBase({ digest: 'other' }),
    kept: false,
  },
])('TV-29 TV-61 a delta against $against is kept: $kept', ({ base, kept }) => {
  expect(keepsDelta(makeItem(10), base)).toBe(kept);
});

test('TV-29 TV-61 a text prepared without a delta keeps none', () => {
  const item = { text: 't', digest: 'target', byteLength: 1 };

  expect(keepsDelta(item, makeBase())).toBe(false);
});

test.each([
  { base: makeBase({ depth: 32 }), at: 'the depth limit' },
  { base: makeBase({ liveDependents: 16 }), at: 'the dependent limit' },
  { base: makeBase({ chainBytes: 1991 }), at: 'the chain bytes limit' },
])('TV-29 TV-61 TV-62 a delta on a base at $at is not kept', ({ base }) => {
  expect(keepsDelta(makeItem(10), base)).toBe(false);
});

// Not under a quarter of the text: kept only if smaller than the full frame.
test.each([
  { fullBytes: 301, kept: true },
  { fullBytes: 300, kept: false },
  { fullBytes: undefined, kept: false },
])(
  'TV-29 TV-61 TV-62 a delta of 300 bytes beside a full frame of $fullBytes is kept: $kept',
  ({ fullBytes, kept }) => {
    expect(keepsDelta(makeItem(300, fullBytes), makeBase())).toBe(kept);
  },
);

test.each([
  { rows: undefined, what: 'no rows', state: 'missing' },
  { rows: [], what: 'an empty chain', state: 'missing' },
  {
    rows: [makeRow('other')],
    what: 'rows that do not end in the id',
    state: 'missing',
  },
  {
    rows: [makeRow('c', { erased_at: '2026-01-01', base_id: 'x' })],
    what: 'an erased target',
    state: 'erased',
  },
])('TV-31 TV-65 $what reads as $state', ({ rows, state }) => {
  expect(decideChain('c', rows)).toBe(state);
});

test('TV-31 TV-42 TV-66 a chain from a root is decoded as it came', () => {
  const chain = [makeRow('a'), makeRow('c', { base_id: 'a' })];

  expect(decideChain('c', chain)).toBe(chain);
});

test('TV-31 TV-42 TV-66 a chain that still names a base is corrupt', () => {
  const chain = [
    makeRow('a', { base_id: 'z' }),
    makeRow('c', { base_id: 'a' }),
  ];

  expect(decideChain('c', chain)).toBe('corrupt');
});
