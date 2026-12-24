// Session reads and sign-out through the instance, over real PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { z } from 'zod';
import {
  Jar,
  SESSION_COOKIE,
  client,
  instance,
  sessionCookieSet,
  sessions,
  rowsOf,
  sql,
  tokenOf,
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

const read = (
  jar: Jar,
  extra: Record<string, string> = {},
  on: Instance = auth,
) =>
  on.sessions.resolveSession(new Headers({ cookie: jar.header(), ...extra }));
const expiry = async (token: string) =>
  (
    await rowsOf(
      `SELECT expires_at::text e FROM session WHERE token = '${token}'`,
      z.object({ e: z.string() }),
    )
  )[0]?.e;

// ---- Session read ----------------------------------------------------------------------------

test('AN-17 AN-41 a stored session authenticates its own user, whatever else the caller sends', async () => {
  const { jar } = await github.signIn({ id: 301, email: 'a301@example.test' });
  const other = await github.signIn({ id: 302, email: 'a302@example.test' });
  const [{ id } = { id: '' }] = await rowsOf(
    `SELECT user_id id FROM account WHERE account_id = '301'`,
    z.object({ id: z.string() }),
  );
  const otherRead = await read(other.jar);
  assert.ok(otherRead.status === 'authenticated');
  const result = await read(jar, {
    'x-user-id': otherRead.actor.userId,
    'x-offscreen-owner': otherRead.user.ownerTag,
    authorization: `Bearer ${tokenOf(other.jar)}`,
  });
  assert.ok(result.status === 'authenticated');
  assert.deepEqual(result.actor, { userId: id });
  assert.equal(result.user.id, id);
  assert.equal(result.user.email, 'a301@example.test');
});

test('AN-18 an unknown, an expired and a revoked session are unauthenticated', async () => {
  const { jar } = await github.signIn({ id: 303, email: 'a303@example.test' });
  const token = tokenOf(jar);
  const unauthenticated = { status: 'unauthenticated' };
  assert.deepEqual(await read(Jar.with('unknown.signature')), unauthenticated);
  await sql(
    `UPDATE session SET expires_at = now() - interval '1 second' WHERE token = '${token}'`,
  );
  assert.deepEqual(await read(jar), unauthenticated);
  const revoked = await github.signIn({ id: 303, email: 'a303@example.test' });
  await sql(`DELETE FROM session WHERE token = '${tokenOf(revoked.jar)}'`);
  assert.deepEqual(await read(revoked.jar), unauthenticated);
});

test('AN-21 AN-47 reads verify the store on every instance and never extend the session', async () => {
  const { jar } = await github.signIn({ id: 305, email: 'a305@example.test' });
  const token = tokenOf(jar);
  const [{ created, expires } = { created: 0, expires: 0 }] = await rowsOf(
    `SELECT extract(epoch FROM created_at)::float8 created, extract(epoch FROM expires_at)::float8 expires FROM session WHERE token = '${token}'`,
    z.object({ created: z.number(), expires: z.number() }),
  );
  assert.ok(expires - created <= 7 * 24 * 3600 + 1, 'lifetime');
  // Inside the SDK's renewal window: a renewing read would move the expiry.
  await sql(
    `UPDATE session SET expires_at = now() + interval '1 hour', updated_at = now() - interval '2 days' WHERE token = '${token}'`,
  );
  const was = await expiry(token);
  const replica = instance();
  for (const on of [auth, replica, auth]) {
    assert.equal((await read(jar, {}, on)).status, 'authenticated');
  }
  // A native read without the per-call flags does not renew either.
  assert.ok(
    await auth.api.getSession({
      headers: new Headers({ cookie: jar.header() }),
    }),
  );
  assert.equal(await expiry(token), was);
  // A revocation through one instance holds at the next read on another.
  assert.equal((await github.signOut(jar)).status, 200);
  assert.equal((await read(jar, {}, replica)).status, 'unauthenticated');
});

// ---- Sign-out --------------------------------------------------------------------------------

test('AN-26 sign-out deletes the session, clears the cookie, and the old cookie no longer authenticates', async () => {
  const { jar } = await github.signIn({ id: 306, email: 'a306@example.test' });
  const token = tokenOf(jar);
  const old = Jar.with(jar.get(SESSION_COOKIE) ?? '');
  const response = await github.signOut(jar);
  assert.equal(response.status, 200);
  const cleared = response.headers
    .getSetCookie()
    .find((line) => line.startsWith(`${SESSION_COOKIE}=`));
  assert.ok(cleared && /Max-Age=0/i.test(cleared));
  assert.equal(await sessions(token), 0);
  assert.equal((await read(old)).status, 'unauthenticated');
});

test('AN-27 sign-out with an expired session succeeds and clears the cookie', async () => {
  const { jar } = await github.signIn({ id: 307, email: 'a307@example.test' });
  await sql(
    `UPDATE session SET expires_at = now() - interval '1 second' WHERE token = '${tokenOf(jar)}'`,
  );
  const expired = await github.signOut(jar);
  assert.equal(expired.status, 200);
  assert.ok(sessionCookieSet(expired));
});

test('AN-29 repeated and concurrent sign-outs revoke only their own session', async () => {
  const current = await github.signIn({ id: 309, email: 'a309@example.test' });
  const other = await github.signIn({ id: 309, email: 'a309@example.test' });
  const responses = await Promise.all(
    Array.from({ length: 3 }, () => github.signOut(current.jar)),
  );
  for (const response of responses) {
    assert.ok([200, 503].includes(response.status), String(response.status));
    if (response.status === 503) {
      assert.ok(!sessionCookieSet(response));
    }
  }
  assert.ok(responses.some((response) => response.status === 200));
  assert.equal(await sessions(tokenOf(current.jar)), 0);
  assert.equal((await github.signOut(current.jar)).status, 200);
  assert.equal((await read(other.jar)).status, 'authenticated');
  assert.equal(await sessions(tokenOf(other.jar)), 1);
});
