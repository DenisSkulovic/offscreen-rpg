// The identity store's integrity, the administration reads, the client address and outbound traffic.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { z } from 'zod';
import { sql as raw } from 'drizzle-orm';
import type { SQL } from 'drizzle-orm';
import { createUserDirectory } from '../../src/index.js';
import { SessionRepository } from '../../src/session/session.repository.js';
import type { Client, Instance } from './fixture.js';
import {
  Jar,
  client,
  instance,
  runtimeStore,
  rowsOf,
  sql,
  useNativeStore,
} from './fixture.js';

let auth: Instance;
let github: Client;
useNativeStore(() => {
  auth = instance();
  github = client(auth);
});

async function userIdFor(githubId: number): Promise<string> {
  const [row] = await rowsOf(
    `SELECT user_id AS id FROM account WHERE account_id = '${String(githubId)}'`,
    z.object({ id: z.string() }),
  );
  return row?.id ?? '';
}

const countRow = z.object({ n: z.coerce.number() });
const errorCode = z.object({
  code: z.string().optional(),
  cause: z.object({ code: z.string().optional() }).optional(),
});
/** The SQLSTATE of a refused statement, on the error or on its cause. */
function pgCode(error: unknown): string | undefined {
  const parsed = errorCode.safeParse(error);
  return parsed.success
    ? (parsed.data.cause?.code ?? parsed.data.code)
    : undefined;
}

async function refused(query: string): Promise<void> {
  await assert.rejects(sql(query), (error: unknown) => {
    const code = pgCode(error);
    // unique_violation, foreign_key_violation
    assert.ok(['23505', '23503'].includes(code ?? ''), String(code));
    return true;
  });
}

// ---- Owned data ------------------------------------------------------------------------------

test('AN-38 the store refuses a second association of one GitHub identity', async () => {
  await github.signIn({ id: 401, email: 'a401@example.test' });
  await github.signIn({ id: 402, email: 'a402@example.test' });
  const other = await userIdFor(402);
  await refused(
    `
  INSERT INTO
    account (id, account_id, provider_id, user_id, updated_at)
  VALUES
    (
      'dup-401',
      '401',
      'github',
      '${other}',
      now()
    )
`,
  );
});

test('AN-39 AN-79 an association or session needs an existing user, and removing the user removes them', async () => {
  await refused(
    `
  INSERT INTO
    account (id, account_id, provider_id, user_id, updated_at)
  VALUES
    (
      'orphan-a',
      '499',
      'github',
      'no-such-user',
      now()
    )
`,
  );
  await refused(
    `
  INSERT INTO
    session (id, token, expires_at, user_id, updated_at)
  VALUES
    (
      'orphan-s',
      'orphan-token',
      now() + interval '1 day',
      'no-such-user',
      now()
    )
`,
  );
  await github.signIn({ id: 403, email: 'a403@example.test' });
  const id = await userIdFor(403);
  await sql(`DELETE FROM "user" WHERE id = '${id}'`);
  const left = await rowsOf(
    `
  SELECT
    (
      SELECT
        count(*)
      FROM
        account
      WHERE
        user_id = '${id}'
    ) + (
      SELECT
        count(*)
      FROM
        session
      WHERE
        user_id = '${id}'
    ) AS n
`,
    countRow,
  );
  assert.equal(Number(left[0]?.n), 0);
});

// ---- Identity reads for administration -------------------------------------------------------

test('AN-31 AN-32 AN-33 AN-85 the administration reads return exactly the requested, existing users', async () => {
  await github.signIn({ id: 404, email: 'a404@example.test' });
  await github.signIn({ id: 405, email: 'a405@example.test' });
  const [a, b] = [await userIdFor(404), await userIdFor(405)];
  const users = createUserDirectory(runtimeStore().db);
  const listed = await users.listSummaries([a, 'no-such-user']);
  assert.equal(listed.length, 1);
  const [record] = listed;
  assert.deepEqual(Object.keys(record ?? {}).sort(), [
    'createdAt',
    'name',
    'userId',
  ]);
  assert.equal(record?.userId, a);
  assert.equal(record.name, 'User 404');
  assert.ok(!Number.isNaN(Date.parse(record.createdAt)));
  assert.deepEqual(
    (await users.listSummaries([a, b])).map((row) => row.userId).sort(),
    [a, b].sort(),
  );
  assert.deepEqual(await users.findSummary(b), {
    ...(await users.listSummaries([b]))[0],
  });
  assert.equal(await users.findSummary('no-such-user'), undefined);
  assert.equal(await users.findUserIdByEmail('a404@example.test'), a);
  assert.equal(await users.findUserIdByEmail('A404@example.test'), undefined);
  assert.equal(await users.findUserIdByEmail('nobody@example.test'), undefined);
});

// ---- Requests from one address ----------------------------------------------------------------

test('AN-90 no number of requests from one address is refused', async () => {
  const from = client(auth, { address: '127.0.0.2' });
  const repeat = async (times: number, request: () => Promise<Response>) => {
    const answers = await Promise.all(Array.from({ length: times }, request));
    return new Set(answers.map(({ status }) => status));
  };

  const starts = await repeat(8, () => from.startSignIn(new Jar()));
  const signOuts = await repeat(70, () => from.signOut(new Jar()));

  assert.deepEqual([starts, signOuts], [new Set([200]), new Set([200])]);
});

test.each([
  { address: '127.0.0.3', kept: '127.0.0.3', id: 411 },
  {
    address: '2001:db8:1:2:3:4:5:6',
    kept: '2001:0db8:0001:0002:0000:0000:0000:0000',
    id: 412,
  },
])(
  'AN-91 a session from $address is stored with $kept',
  async ({ address, kept, id }) => {
    await client(auth, { address }).signIn({
      id,
      email: `a${String(id)}@example.test`,
    });

    const stored = await rowsOf(
      `SELECT ip_address AS address FROM session WHERE user_id = '${await userIdFor(id)}'`,
      z.object({ address: z.string() }),
    );

    assert.deepEqual(stored, [{ address: kept }]);
  },
);

// ---- Pruning ---------------------------------------------------------------------------------

async function rowsWhere(table: string, where: string): Promise<number> {
  const [row] = await rowsOf(
    `SELECT count(*)::int AS n FROM ${table} WHERE ${where}`,
    countRow,
  );
  return Number(row?.n);
}
/** Background pruning may finish after the response; wait a bounded time for it. */
async function eventually(check: () => Promise<boolean>): Promise<boolean> {
  for (let i = 0; i < 50 && !(await check()); i += 1) {
    await new Promise((done) => setTimeout(done, 20));
  }
  return await check();
}

test('AN-51 a sign-in deletes expired sessions', async () => {
  await github.signIn({ id: 407, email: 'a407@example.test' });
  const id = await userIdFor(407);
  const insertExpired = (token: string) =>
    sql(
      `
  INSERT INTO
    session (id, token, expires_at, user_id, updated_at)
  VALUES
    (
      '${token}',
      '${token}',
      now() - interval '1 minute',
      '${id}',
      now()
    )
`,
    );
  await insertExpired('expired-407');
  await github.signIn({ id: 408, email: 'a408@example.test' });
  assert.ok(
    await eventually(
      async () => (await rowsWhere('session', `token = 'expired-407'`)) === 0,
    ),
  );
  assert.equal(await rowsWhere('session', 'expires_at < now()'), 0);
});

test('AN-52 a sign-in deletes expired OAuth state', async () => {
  await sql(
    `
  INSERT INTO
    verification (id, identifier, value, expires_at, updated_at)
  VALUES
    (
      'stale-state',
      'stale-state',
      'x',
      now() - interval '1 minute',
      now()
    )
`,
  );
  // A fresh instance has not pruned yet.
  await client(instance()).signIn({ id: 410, email: 'a410@example.test' });
  assert.ok(
    await eventually(
      async () => (await rowsWhere('verification', `id = 'stale-state'`)) === 0,
    ),
  );
});

const planRow = z.object({ 'QUERY PLAN': z.string() });

/** Expired rows of both tables, one more than a sign-in removes, among many that have not expired. */
async function insertExpiring(userId: string): Promise<void> {
  const rows = `
  SELECT
    'bulk-' || n AS id,
    now() + (CASE WHEN n <= 102 THEN -1 ELSE 1 END) * interval '1 day' AS expires_at
  FROM
    generate_series(1, 5000) AS n
`;
  await sql(
    `
  INSERT INTO
    session (id, token, expires_at, user_id, updated_at)
  SELECT
    bulk.id,
    bulk.id,
    bulk.expires_at,
    '${userId}',
    now()
  FROM
    (${rows}) AS bulk
`,
  );
  await sql(
    `
  INSERT INTO
    verification (id, identifier, value, expires_at, updated_at)
  SELECT
    bulk.id,
    bulk.id,
    'x',
    bulk.expires_at,
    now()
  FROM
    (${rows}) AS bulk
`,
  );
  await sql('ANALYZE session');
  await sql('ANALYZE verification');
}

/** A user with 102 expired rows of each table and no others that expired. */
async function userWithExpiredRows(githubId: number): Promise<void> {
  const email = `a${String(githubId)}@example.test`;
  await github.signIn({ id: githubId, email });
  await sql("DELETE FROM session WHERE expires_at < now() OR id LIKE 'bulk-%'");
  await sql(
    "DELETE FROM verification WHERE expires_at < now() OR id LIKE 'bulk-%'",
  );
  await insertExpiring(await userIdFor(githubId));
}

test('AN-109 a removal takes at most 100 expired rows of each table', async () => {
  await userWithExpiredRows(411);

  await new SessionRepository(runtimeStore().db).deleteExpired(new Date());

  assert.equal(await rowsWhere('session', 'expires_at < now()'), 2);
  assert.equal(await rowsWhere('verification', 'expires_at < now()'), 2);
});

test('AN-109 a removal finds expired rows by their index and passes a row that is held', async () => {
  await userWithExpiredRows(412);
  const { db } = runtimeStore();
  const plans: string[] = [];
  const run = db.execute.bind(db);
  // The same database, which also keeps the plan of every statement that it runs.
  const explaining = Object.assign(db, {
    execute: async (statement: SQL) => {
      const { rows } = await run(raw`EXPLAIN ${statement}`);
      plans.push(rows.map((row) => planRow.parse(row)['QUERY PLAN']).join());
      return await run(statement);
    },
  });
  const repository = new SessionRepository(explaining);

  // Another removal that has not committed yet holds its row like this.
  await runtimeStore().db.transaction(async (tx) => {
    await tx.execute(
      raw`SELECT id FROM session WHERE id = 'bulk-1' FOR UPDATE`,
    );
    await repository.deleteExpired(new Date());
  });

  assert.equal(await rowsWhere('session', `id = 'bulk-1'`), 1);
  assert.equal(await rowsWhere('session', 'expires_at < now()'), 2);
  assert.match(plans[0] ?? '', /session_expiresAt_idx/);
  assert.match(plans[1] ?? '', /verification_expiresAt_idx/);
});
