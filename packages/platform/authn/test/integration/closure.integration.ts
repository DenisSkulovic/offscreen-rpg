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

async function isClosed(userId: string) {
  const { db } = runtimeStore();
  const closures = createAccountClosures(db);
  return await db.transaction((tx) => closures.isClosed(tx, userId));
}

test('AN-118 the session from before an account closed reads as closed; other accounts stay open', async () => {
  const { jar } = await github.signIn({ id: 701, email: 'c701@example.test' });
  const other = await github.signIn({ id: 702, email: 'c702@example.test' });
  await close(await userOf(701));
  assert.deepEqual(await read(jar), { kind: 'closed' });
  assert.equal((await read(other.jar)).kind, 'authenticated');
});

test('AN-96 AN-118 a sign-in of a closed account reaches the same user with a session that reads as closed', async () => {
  const identity = { id: 703, email: 'c703@example.test' };
  await github.signIn(identity);
  const userId = await userOf(703);
  await close(userId);
  const { jar } = await github.signIn(identity);
  assert.deepEqual(await read(jar), { kind: 'closed' });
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
