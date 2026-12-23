import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { toDrizzle } from './drizzle.mapper.js';

test('AN-35 only a PostgreSQL Drizzle database is taken for the package tables', () => {
  const { db } = scriptedDatabase();
  assert.equal(toDrizzle(db), db);
  for (const other of [{}, { select: () => void 0 }]) {
    assert.throws(
      () => toDrizzle(other),
      new TypeError('AuthN needs a PostgreSQL Drizzle database.'),
    );
  }
});
