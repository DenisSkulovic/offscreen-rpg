import assert from 'node:assert/strict';
import { test } from 'node:test';
import { drizzle } from 'drizzle-orm/pg-proxy';
import {
  findLocalAdminUserIdByEmail,
  readAdminAccount,
  readAdminAccounts,
} from '../src/admin-accounts.js';

/** The real query builder; `rows` stands in for PostgreSQL. */
function recordingDb(rows: unknown[][]) {
  const queries: { sql: string; params: unknown[] }[] = [];
  const db = drizzle(async (sql, params) => {
    queries.push({ sql, params });
    return { rows };
  });
  return { db, queries };
}

const adaRow = ['u1', 'Ada', '2026-01-02 03:04:05'];
const ada = {
  userId: 'u1',
  name: 'Ada',
  createdAt: '2026-01-02T03:04:05.000Z',
};
const columns = 'select "id", "name", "created_at" from "user"';

test('the account list asks only for the listed IDs and three columns', async () => {
  const { db, queries } = recordingDb([adaRow]);
  assert.deepEqual(await readAdminAccounts(db, ['u1', 'u2']), [ada]);
  assert.deepEqual(queries, [
    {
      sql: `${columns} where "user"."id" in ($1, $2)`,
      params: ['u1', 'u2'],
    },
  ]);
});

test('an empty ID list runs no query', async () => {
  const { db, queries } = recordingDb([adaRow]);
  assert.deepEqual(await readAdminAccounts(db, []), []);
  assert.equal(queries.length, 0);
});

test('one account is read by exact ID, and a missing one is undefined', async () => {
  const found = recordingDb([adaRow]);
  assert.deepEqual(await readAdminAccount(found.db, 'u1'), ada);
  assert.deepEqual(found.queries, [
    { sql: `${columns} where "user"."id" = $1`, params: ['u1'] },
  ]);
  assert.equal(await readAdminAccount(recordingDb([]).db, 'nobody'), undefined);
});

test('the email lookup returns an ID only for exactly one user', async () => {
  const one = recordingDb([['u1']]);
  assert.equal(await findLocalAdminUserIdByEmail(one.db, 'a@x.test'), 'u1');
  assert.deepEqual(one.queries[0]?.params, ['a@x.test', 2]);
  assert.match(one.queries[0]?.sql ?? '', /^select "id" from "user" where/);
  for (const rows of [[], [['u1'], ['u2']]]) {
    assert.equal(
      await findLocalAdminUserIdByEmail(recordingDb(rows).db, 'a@x.test'),
      undefined,
    );
  }
});
