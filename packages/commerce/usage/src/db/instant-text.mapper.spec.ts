import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { expect, test } from 'vitest';
import { iso } from './instant-text.mapper.js';

test('USG-103 an instant is asked for as UTC text to the microsecond, so that it goes back unchanged', () => {
  const instant = iso(sql`${'moment'}::timestamptz`);

  const query = new PgDialect().sqlToQuery(instant);

  expect(query.sql).toBe(
    `to_char($1::timestamptz AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS.US"Z"')`,
  );
  expect(query.params).toStrictEqual(['moment']);
});
