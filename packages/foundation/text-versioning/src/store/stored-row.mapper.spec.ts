import assert from 'node:assert/strict';
import { test } from 'vitest';
import { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  toBasesById,
  toChainsByTarget,
  toErasedRow,
  toStoredRow,
} from './stored-row.mapper.js';
import type { ChainRow, PreparedText } from './store.types.js';

const prepared: PreparedText = { text: 't', digest: 'd', byteLength: 1 };
const statement = (value: unknown) => {
  assert.ok(value instanceof SQL);
  return new PgDialect().sqlToQuery(value).sql;
};

test('TV-29 TV-33 TV-55 a live row carries the scope, digest, size, frame and chain under a new id, stamped when written', () => {
  const frame = { encoding: 'zstd-delta', payload: Buffer.from('f') } as const;
  const chain = { frame, baseId: 'base', depth: 2, chainBytes: 9 };
  const first = toStoredRow('scope', prepared, chain);
  const second = toStoredRow('scope', prepared, chain);
  assert.notEqual(first.id, second.id);
  const { id, createdAt, ...rest } = first;
  assert.match(id, /^[0-9a-f-]{36}$/);
  // The wall clock, not the transaction's start: texts of one call keep their order.
  assert.equal(statement(createdAt), 'clock_timestamp()');
  assert.deepEqual(rest, {
    scopeId: 'scope',
    digest: 'd',
    byteLength: 1,
    encoding: 'zstd-delta',
    payload: frame.payload,
    baseId: 'base',
    depth: 2,
    chainBytes: 9,
  });
});

test('TV-30 a tombstone keeps the identity and encoding of the text, with no frame and no base', () => {
  const payload = Buffer.from('f');
  const full = { encoding: 'zstd', payload } as const;
  const delta = { encoding: 'zstd-delta', payload } as const;
  const base = { id: 'b', digest: 'bd', delta };
  for (const [item, encoding] of [
    [{ ...prepared, full, base }, 'zstd'],
    [{ ...prepared, base }, 'zstd-delta'],
    // A tombstone of a text prepared with neither frame keeps the raw encoding.
    [prepared, 'raw'],
  ] as const) {
    const { id, createdAt, erasedAt, ...rest } = toErasedRow('scope', item);
    assert.match(id, /^[0-9a-f-]{36}$/);
    assert.equal(statement(createdAt), 'clock_timestamp()');
    assert.equal(statement(erasedAt), 'now()');
    assert.deepEqual(rest, {
      scopeId: 'scope',
      digest: 'd',
      byteLength: 1,
      encoding,
      baseId: null,
      depth: 0,
      chainBytes: 0,
      payload: null,
    });
  }
});

test('TV-29 base rows become facts by id, with the dependent count as a number', () => {
  assert.deepEqual(
    toBasesById([
      {
        id: 'a',
        digest: 'd',
        depth: 1,
        chain_bytes: 5,
        live_dependents: '3',
      },
    ]),
    new Map([
      ['a', { digest: 'd', depth: 1, chainBytes: 5, liveDependents: 3 }],
    ]),
  );
});

test('TV-31 chain rows are grouped by their target, keeping their order', () => {
  const row = (target: string, id: string): ChainRow => ({
    target,
    id,
    digest: 'd',
    base_id: null,
    encoding: 'raw',
    payload: null,
    erased_at: null,
  });
  const [a1, b1, a2] = [row('a', '1'), row('b', '2'), row('a', '3')];
  assert.deepEqual(
    toChainsByTarget([a1, b1, a2]),
    new Map([
      ['a', [a1, a2]],
      ['b', [b1]],
    ]),
  );
});
