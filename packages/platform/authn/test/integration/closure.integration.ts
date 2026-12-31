// A closed account over real PostgreSQL: what its sessions read as, and the reader for others.
// No operation of the package closes an account yet, so each case inserts the row.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { z } from 'zod';
import { createAccountClosures } from '../../src/index.js';
import type { Client, Instance, Jar } from './fixture.js';
import {
  client,
  count,
  instance,
  rowsOf,
  runtimeStore,
  sql,
  useNativeStore,
} from './fixture.js';

let auth: Instance;
let github: Client;
useNativeStore(() => {
  auth = instance();
  github = client(auth);
});

async function read(jar: Jar) {
  return await auth.sessions.resolveSession(
    new Headers({ cookie: jar.header() }),
  );
}

async function userOf(githubId: number): Promise<string> {
  const [row] = await rowsOf(
    `SELECT user_id id FROM account WHERE account_id = '${String(githubId)}'`,
    z.object({ id: z.string() }),
  );
  return row?.id ?? '';
}

async function close(userId: string) {
  await sql(`INSERT INTO account_closure (user_id) VALUES ('${userId}')`);
}

async function closedDaysAgo(userId: string, days: string) {
  await sql(
    `INSERT INTO account_closure (user_id, closed_at) VALUES ('${userId}', now() - interval '${days}')`,
  );
}

async function sessionsOf(userId: string) {
  return await count(
    `SELECT count(*)::int AS n FROM session WHERE user_id = '${userId}'`,
  );
}

async function restore(userId: string, jar: Jar) {
  const resolution = await read(jar);
  assert.ok(resolution.kind === 'closed');
  return await auth.closures.restore(userId, resolution.sessionId);
}

async function isClosed(userId: string) {
  const { db } = runtimeStore();
  const closures = createAccountClosures(db);
  return await db.transaction((tx) => closures.isClosed(tx, userId));
}

test('AN-118 the session from before an account closed reads as closed; other accounts stay open', async () => {
  const { jar } = await github.signIn({ id: 701, email: 'c701@example.test' });
  const other = await github.signIn({ id: 702, email: 'c702@example.test' });
  await close(await userOf(701));
  assert.equal((await read(jar)).kind, 'closed');
  assert.equal((await read(other.jar)).kind, 'authenticated');
});

test('AN-96 AN-118 a sign-in of a closed account reaches the same user with a session that reads as closed', async () => {
  const identity = { id: 703, email: 'c703@example.test' };
  await github.signIn(identity);
  const userId = await userOf(703);
  await close(userId);
  const { jar } = await github.signIn(identity);
  assert.equal((await read(jar)).kind, 'closed');
  assert.equal(
    await count(
      `SELECT count(*)::int AS n FROM session WHERE user_id = '${userId}'`,
    ),
    2,
  );
  assert.equal(await isClosed(userId), true, 'signing in does not restore');
});

test('AN-119 AN-79 the reader says whether a user is closed, and the closure goes with its user', async () => {
  await github.signIn({ id: 704, email: 'c704@example.test' });
  const userId = await userOf(704);
  assert.equal(await isClosed(userId), false);
  await close(userId);
  assert.equal(await isClosed(userId), true);
  await sql(`DELETE FROM "user" WHERE id = '${userId}'`);
  assert.equal(await isClosed(userId), false);
});

test('AN-118 AN-119 a closure that cannot be read opens nothing: unavailable, and the reader rejects', async () => {
  const { jar } = await github.signIn({ id: 705, email: 'c705@example.test' });
  const userId = await userOf(705);
  await sql('REVOKE SELECT ON account_closure FROM game_runtime');
  try {
    assert.deepEqual(await read(jar), { kind: 'unavailable' });
    await assert.rejects(() => isClosed(userId));
  } finally {
    await sql('GRANT SELECT ON account_closure TO game_runtime');
  }
});

test('AN-121 AN-97 restoring opens the same account to the asking session alone', async () => {
  const identity = { id: 706, email: 'c706@example.test' };
  const before = await github.signIn(identity);
  const userId = await userOf(706);
  const other = await github.signIn({ id: 707, email: 'c707@example.test' });
  await closedDaysAgo(userId, '29 days 23 hours');
  const { jar } = await github.signIn(identity);

  assert.equal(await restore(userId, jar), 'restored');

  const open = await read(jar);
  assert.ok(open.kind === 'authenticated');
  assert.equal(open.user.id, userId);
  assert.equal(open.user.email, identity.email);
  assert.deepEqual(await read(before.jar), { kind: 'unauthenticated' });
  assert.equal(await sessionsOf(userId), 1);
  assert.equal((await read(other.jar)).kind, 'authenticated');
});

test('AN-121 two restores at once leave the session of the first one', async () => {
  const identity = { id: 710, email: 'c710@example.test' };
  const { jar: first } = await github.signIn(identity);
  const { jar: second } = await github.signIn(identity);
  const userId = await userOf(710);
  await close(userId);
  const asking = await Promise.all([read(first), read(second)]);

  const answers = await Promise.all(
    asking.map((resolution) => {
      assert.ok(resolution.kind === 'closed');
      return auth.closures.restore(userId, resolution.sessionId);
    }),
  );

  assert.deepEqual(answers, ['restored', 'restored']);

  assert.equal(await sessionsOf(userId), 1);
});

test('AN-121 a restore of an open account ends no session', async () => {
  const identity = { id: 708, email: 'c708@example.test' };
  const first = await github.signIn(identity);
  await github.signIn(identity);
  const userId = await userOf(708);

  assert.equal(await auth.closures.restore(userId, 'none'), 'restored');

  assert.equal(await sessionsOf(userId), 2);
  assert.equal((await read(first.jar)).kind, 'authenticated');
});

test('AN-122 after 30 times 24 hours a restore is refused and changes nothing', async () => {
  const identity = { id: 709, email: 'c709@example.test' };
  await github.signIn(identity);
  const userId = await userOf(709);
  await closedDaysAgo(userId, '30 days 1 second');
  const { jar } = await github.signIn(identity);

  assert.equal(await restore(userId, jar), 'expired');

  assert.equal((await read(jar)).kind, 'closed');
  assert.equal(await sessionsOf(userId), 2);
  assert.equal(await isClosed(userId), true);
});
