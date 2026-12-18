import assert from 'node:assert/strict';
import { test } from 'node:test';
import { PgDialect } from 'drizzle-orm/pg-core';
import type { SQL } from 'drizzle-orm';
import type { Tx } from '@offscreen/db';
import { ensureIndexed, pruneIndexed } from '../../src/search/indexed-text.js';

const dialect = new PgDialect();

function fakeTx(presentDigests: string[] = []) {
  const statements: string[] = [];
  const tx = {
    execute: (statement: SQL) => {
      const text = dialect.sqlToQuery(statement).sql;
      statements.push(text);
      if (text.includes('select digest from collection_search_text')) {
        return Promise.resolve({
          rows: presentDigests.map((digest) => ({ digest })),
        });
      }
      return Promise.resolve({ rows: [] });
    },
  } as unknown as Tx;
  return { tx, statements };
}

const COLLECTION = '00000000-0000-4000-8000-000000000001';

test('ensureIndexed writes the text row and chunks for a missing digest only', async () => {
  const { tx, statements } = fakeTx(['a']);
  await ensureIndexed(
    tx,
    COLLECTION,
    new Map<string, string | undefined>([
      ['a', 'already indexed'],
      ['b', 'fresh text'],
    ]),
  );
  assert.equal(
    statements.filter((s) => s.includes('insert into collection_search_text'))
      .length,
    1,
  );
  assert.equal(
    statements.filter((s) => s.includes('insert into collection_search_chunk'))
      .length,
    1,
  );
});

test('ensureIndexed with every digest present writes nothing', async () => {
  const { tx, statements } = fakeTx(['a']);
  await ensureIndexed(tx, COLLECTION, new Map([['a', 'x']]));
  assert.equal(
    statements.filter((s) => s.startsWith('\n    insert')).length,
    0,
  );
  assert.ok(!statements.some((s) => s.includes('insert into')));
});

test('pruneIndexed keeps open versions and eager-covered editions, and ignores no digests', async () => {
  const empty = fakeTx();
  await pruneIndexed(empty.tx, COLLECTION, []);
  assert.equal(empty.statements.length, 0);

  const { tx, statements } = fakeTx();
  await pruneIndexed(tx, COLLECTION, ['a']);
  const [statement] = statements;
  assert.ok(statement?.includes('delete from collection_search_text'));
  assert.ok(statement?.includes('v.to_edition is null)'));
  assert.ok(statement?.includes("e.mode = 'eager'"));
});
