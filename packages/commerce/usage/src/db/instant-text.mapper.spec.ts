import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { iso } from './instant-text.mapper.js';

test('an instant is asked for as UTC text to the microsecond, of exactly the given expression', () => {
  const query = new PgDialect().sqlToQuery(iso(sql`${'moment'}::timestamptz`));
  assert.deepEqual(query.params, ['moment']);
  assert.match(query.sql, /\(\$1::timestamptz at time zone 'UTC'/);
  assert.match(query.sql, /HH24:MI:SS\.US"Z"/);
});
