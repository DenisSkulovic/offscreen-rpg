import { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';

import {
  toBasesById,
  toChainsByTarget,
  toErasedRow,
  toStoredRow,
} from './stored-row.mapper.js';
import type { ChainRow, PreparedText } from './store.types.js';

const PREPARED: PreparedText = { text: 't', digest: 'd', byteLength: 1 };
const PAYLOAD = Buffer.from('f');
const DELTA = { encoding: 'zstd-delta', payload: PAYLOAD } as const;
const BASE = { id: 'b', digest: 'bd', delta: DELTA };
const UUID = /^[0-9a-f-]{36}$/;

/** The SQL a row value stands for. */
function toStatement(value: unknown): string | undefined {
  return value instanceof SQL
    ? new PgDialect().sqlToQuery(value).sql
    : undefined;
}

function makeChainRow(target: string, id: string): ChainRow {
  return {
    target,
    id,
    digest: 'd',
    base_id: null,
    encoding: 'raw',
    payload: null,
    erased_at: null,
  };
}

test('TV-29 TV-33 TV-55 a live row carries the scope, digest, size, frame and chain under a new id, stamped when written', () => {
  const chain = { frame: DELTA, baseId: 'base', depth: 2, chainBytes: 9 };

  const rows = [
    toStoredRow('scope', PREPARED, chain),
    toStoredRow('scope', PREPARED, chain),
  ] as const;

  const [{ id, createdAt, ...rest }, second] = rows;
  expect(id).not.toBe(second.id);
  expect(id).toMatch(UUID);
  // The wall clock, not the transaction's start: texts of one call keep their order.
  expect(toStatement(createdAt)).toBe('clock_timestamp()');
  expect(rest).toStrictEqual({
    scopeId: 'scope',
    digest: 'd',
    byteLength: 1,
    encoding: 'zstd-delta',
    payload: PAYLOAD,
    baseId: 'base',
    depth: 2,
    chainBytes: 9,
  });
});

test.each([
  {
    prepared: 'with both frames',
    item: {
      ...PREPARED,
      full: { encoding: 'zstd', payload: PAYLOAD },
      base: BASE,
    } as const,
    encoding: 'zstd',
  },
  {
    prepared: 'with a delta only',
    item: { ...PREPARED, base: BASE },
    encoding: 'zstd-delta',
  },
  { prepared: 'with neither frame', item: PREPARED, encoding: 'raw' },
])(
  'TV-30 a tombstone of a text prepared $prepared keeps its identity and the $encoding encoding, with no frame and no base',
  ({ item, encoding }) => {
    const row = toErasedRow('scope', item);

    const { id, createdAt, erasedAt, ...rest } = row;
    expect(id).toMatch(UUID);
    expect(toStatement(createdAt)).toBe('clock_timestamp()');
    expect(toStatement(erasedAt)).toBe('now()');
    expect(rest).toStrictEqual({
      scopeId: 'scope',
      digest: 'd',
      byteLength: 1,
      encoding,
      baseId: null,
      depth: 0,
      chainBytes: 0,
      payload: null,
    });
  },
);

test('TV-29 base rows become facts by id, with the dependent count as a number', () => {
  const row = {
    id: 'a',
    digest: 'd',
    depth: 1,
    chain_bytes: 5,
    live_dependents: '3',
  };

  const bases = toBasesById([row]);

  expect(bases).toStrictEqual(
    new Map([
      ['a', { digest: 'd', depth: 1, chainBytes: 5, liveDependents: 3 }],
    ]),
  );
});

test('TV-31 chain rows are grouped by their target, keeping their order', () => {
  const a1 = makeChainRow('a', '1');
  const b1 = makeChainRow('b', '2');
  const a2 = makeChainRow('a', '3');

  const chains = toChainsByTarget([a1, b1, a2]);

  expect(chains).toStrictEqual(
    new Map([
      ['a', [a1, a2]],
      ['b', [b1]],
    ]),
  );
});
