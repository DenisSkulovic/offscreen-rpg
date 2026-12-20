// The identity store's integrity, the administration reads, rate limits and outbound traffic.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { test } from 'node:test';
import { z } from 'zod';
import {
  createAuth,
  findUserIdByEmailForAdminSetup,
  readUserSummaryForAdmin,
  readUserSummariesForAdmin,
} from '../../src/index.js';
import {
  CONFIG,
  Jar,
  client,
  instance,
  must,
  runtimeStore,
  portOf,
  rowsOf,
  sql,
  unreachableStore,
  useNativeStore,
  type Client,
  type Instance,
} from './fixture.js';

let auth: Instance;
let github: Client;
useNativeStore(() => {
  auth = instance();
  github = client(auth);
});

const userIdFor = async (githubId: number) =>
  (
    await rowsOf(
      `SELECT user_id id FROM account WHERE account_id = '${String(githubId)}'`,
      z.object({ id: z.string() }),
    )
  )[0]?.id ?? '';

const countRow = z.object({ n: z.coerce.number() });
const errorCode = z.object({
  code: z.string().optional(),
  cause: z.object({ code: z.string().optional() }).optional(),
});
/** The SQLSTATE of a refused statement, on the error or on its cause. */
const pgCode = (error: unknown) => {
  const parsed = errorCode.safeParse(error);
  return parsed.success
    ? (parsed.data.cause?.code ?? parsed.data.code)
    : undefined;
};

const refused = (query: string) =>
  assert.rejects(sql(query), (error: unknown) => {
    const code = pgCode(error);
    // unique_violation, foreign_key_violation
    assert.ok(['23505', '23503'].includes(code ?? ''), String(code));
    return true;
  });

// ---- Owned data ------------------------------------------------------------------------------

test('AN-38 the store refuses a second association of one GitHub identity', async () => {
  await github.signIn({ id: 401, email: 'a401@example.test' });
  await github.signIn({ id: 402, email: 'a402@example.test' });
  const other = await userIdFor(402);
  await refused(
    `INSERT INTO account (id, account_id, provider_id, user_id, updated_at)
     VALUES ('dup-401', '401', 'github', '${other}', now())`,
  );
});

test('AN-39 an association or session needs an existing user, and removing the user removes them', async () => {
  await refused(
    `INSERT INTO account (id, account_id, provider_id, user_id, updated_at)
     VALUES ('orphan-a', '499', 'github', 'no-such-user', now())`,
  );
  await refused(
    `INSERT INTO session (id, token, expires_at, user_id, updated_at)
     VALUES ('orphan-s', 'orphan-token', now() + interval '1 day', 'no-such-user', now())`,
  );
  await github.signIn({ id: 403, email: 'a403@example.test' });
  const id = await userIdFor(403);
  await sql(`DELETE FROM "user" WHERE id = '${id}'`);
  const left = await rowsOf(
    `SELECT (SELECT count(*) FROM account WHERE user_id = '${id}')
          + (SELECT count(*) FROM session WHERE user_id = '${id}') AS n`,
    countRow,
  );
  assert.equal(Number(left[0]?.n), 0);
});

// ---- Identity reads for administration -------------------------------------------------------

test('AN-31 AN-32 AN-33 the administration reads return exactly the requested, existing users', async () => {
  await github.signIn({ id: 404, email: 'a404@example.test' });
  await github.signIn({ id: 405, email: 'a405@example.test' });
  const [a, b] = [await userIdFor(404), await userIdFor(405)];
  const store = runtimeStore().db;
  const listed = await readUserSummariesForAdmin(store, [a, 'no-such-user']);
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
    (await readUserSummariesForAdmin(store, [a, b]))
      .map((row) => row.userId)
      .sort(),
    [a, b].sort(),
  );
  assert.deepEqual(await readUserSummaryForAdmin(store, b), {
    ...(await readUserSummariesForAdmin(store, [b]))[0],
  });
  assert.equal(await readUserSummaryForAdmin(store, 'no-such-user'), undefined);
  assert.equal(
    await findUserIdByEmailForAdminSetup(store, 'a404@example.test'),
    a,
  );
  assert.equal(
    await findUserIdByEmailForAdminSetup(store, 'A404@example.test'),
    undefined,
  );
  assert.equal(
    await findUserIdByEmailForAdminSetup(store, 'nobody@example.test'),
    undefined,
  );
});

test('AN-34 a store failure rejects each administration read', async () => {
  const down = unreachableStore().db;
  await assert.rejects(readUserSummariesForAdmin(down, ['u1']));
  await assert.rejects(readUserSummaryForAdmin(down, 'u1'));
  await assert.rejects(findUserIdByEmailForAdminSetup(down, 'a@example.test'));
});

// ---- Rate limits -----------------------------------------------------------------------------

test('AN-48 limits are counted per address and path in the store, across instances', async () => {
  const replicas = [
    client(auth, { address: '127.0.0.2' }),
    client(instance(), { address: '127.0.0.2' }),
  ];
  const burst = async (
    from: Client[],
    path: string,
    n: number,
    body: unknown,
  ) => {
    const statuses = await Promise.all(
      Array.from({ length: n }, (_, i) =>
        must(from[i % from.length]).post(path, body),
      ),
    );
    const counts: Record<number, number> = {};
    for (const { status } of statuses) {
      counts[status] = (counts[status] ?? 0) + 1;
    }
    return counts;
  };
  const before = await rowsOf(
    'SELECT count(*)::int n FROM verification',
    countRow,
  );
  assert.deepEqual(
    await burst(replicas, '/sign-in/social', 8, {
      provider: 'github',
      callbackURL: '/library',
    }),
    { 200: 3, 429: 5 },
  );
  const after = await rowsOf(
    'SELECT count(*)::int n FROM verification',
    countRow,
  );
  assert.equal(
    Number(after[0]?.n) - Number(before[0]?.n),
    3,
    'a limited start stores no state',
  );
  const signOuts = [
    client(auth, { address: '127.0.0.3' }),
    client(instance(), { address: '127.0.0.3' }),
  ];
  assert.deepEqual(await burst(signOuts, '/sign-out', 70, {}), {
    200: 60,
    429: 10,
  });
  // Per address and path: neither burst limited the other address or path.
  assert.deepEqual(await burst(replicas, '/sign-out', 1, {}), { 200: 1 });
  assert.equal((await github.signOut(new Jar())).status, 200);
});

// ---- Outbound traffic ------------------------------------------------------------------------

test('AN-45 the instance sends no telemetry, though the SDK would if it were on', async () => {
  const received: string[] = [];
  const sink = createServer((request, response) => {
    received.push(request.url ?? '');
    response.end();
  });
  await new Promise<void>((done) => sink.listen(0, '127.0.0.1', done));
  const previous = process.env.BETTER_AUTH_TELEMETRY_ENDPOINT;
  process.env.BETTER_AUTH_TELEMETRY_ENDPOINT = `http://127.0.0.1:${String(portOf(sink))}/t`;
  const settle = () => new Promise((done) => setTimeout(done, 500));
  try {
    const product = createAuth(runtimeStore().db, CONFIG);
    await product.$context;
    await client(product).signIn({ id: 406, email: 'a406@example.test' });
    await settle();
    assert.deepEqual(received, []);
    // Positive control: the same SDK with telemetry on does reach the endpoint.
    const { betterAuth } = await import('better-auth');
    const { authOptions } = await import('../../src/index.js');
    const control = betterAuth({
      ...authOptions(runtimeStore().db, CONFIG),
      telemetry: { enabled: true },
    });
    await control.$context;
    await settle();
    assert.ok(received.length > 0, 'the telemetry probe is live');
  } finally {
    if (previous === undefined) {
      delete process.env.BETTER_AUTH_TELEMETRY_ENDPOINT;
    } else {
      process.env.BETTER_AUTH_TELEMETRY_ENDPOINT = previous;
    }
    await new Promise((done) => sink.close(done));
  }
});

// ---- Pruning ---------------------------------------------------------------------------------

const rowsWhere = async (table: string, where: string) =>
  Number(
    (
      await rowsOf(
        `SELECT count(*)::int n FROM ${table} WHERE ${where}`,
        countRow,
      )
    )[0]?.n,
  );
/** Background pruning may finish after the response; wait a bounded time for it. */
async function eventually(check: () => Promise<boolean>) {
  for (let i = 0; i < 50 && !(await check()); i += 1) {
    await new Promise((done) => setTimeout(done, 20));
  }
  return check();
}

test('AN-51 a sign-in deletes expired sessions, and a failed deletion does not fail it', async () => {
  await github.signIn({ id: 407, email: 'a407@example.test' });
  const id = await userIdFor(407);
  const insertExpired = (token: string) =>
    sql(
      `INSERT INTO session (id, token, expires_at, user_id, updated_at)
       VALUES ('${token}', '${token}', now() - interval '1 minute', '${id}', now())`,
    );
  await insertExpired('expired-407');
  await github.signIn({ id: 408, email: 'a408@example.test' });
  assert.ok(
    await eventually(
      async () => (await rowsWhere('session', `token = 'expired-407'`)) === 0,
    ),
  );
  assert.equal(await rowsWhere('session', 'expires_at < now()'), 0);

  await insertExpired('expired-407b');
  await sql('REVOKE DELETE ON session FROM game_runtime');
  try {
    const { response } = await github.signIn({
      id: 409,
      email: 'a409@example.test',
    });
    assert.equal(response.status, 302);
    assert.doesNotMatch(response.headers.get('location') ?? '', /error=/);
  } finally {
    await sql('GRANT DELETE ON session TO game_runtime');
  }
});

test('AN-52 a callback deletes expired OAuth state', async () => {
  await sql(
    `INSERT INTO verification (id, identifier, value, expires_at, updated_at)
     VALUES ('stale-state', 'stale-state', 'x', now() - interval '1 minute', now())`,
  );
  // A fresh instance has not pruned yet.
  await client(instance()).signIn({ id: 410, email: 'a410@example.test' });
  assert.ok(
    await eventually(
      async () => (await rowsWhere('verification', `id = 'stale-state'`)) === 0,
    ),
  );
});

test('AN-53 a restarted rate-limit window deletes counters idle past the longest window', async () => {
  const hourAgo = Date.now() - 3_600_000;
  await sql(
    `INSERT INTO rate_limit (id, key, count, last_request) VALUES
       ('idle', '127.0.0.8|/sign-out', 1, ${String(hourAgo)}),
       ('restart', '127.0.0.9|/sign-out', 1, ${String(hourAgo)})`,
  );
  const restarted = client(auth, { address: '127.0.0.9' });
  assert.equal((await restarted.signOut(new Jar())).status, 200);
  assert.ok(
    await eventually(
      async () => (await rowsWhere('rate_limit', `id = 'idle'`)) === 0,
    ),
  );
});
