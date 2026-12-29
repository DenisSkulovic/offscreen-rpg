// Session reads and sign-out through the instance, over real PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { z } from 'zod';
import type { SessionResolution } from '../../src/index.js';
import type { Client, Instance } from './fixture.js';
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
} from './fixture.js';

let auth: Instance;
let github: Client;
useNativeStore(() => {
  auth = instance();
  github = client(auth);
});

async function read(
  jar: Jar,
  extra: Record<string, string> = {},
  on: Instance = auth,
): Promise<SessionResolution> {
  return await on.sessions.resolveSession(
    new Headers({ cookie: jar.header(), ...extra }),
  );
}
async function expiry(token: string): Promise<string | undefined> {
  const [row] = await rowsOf(
    `SELECT expires_at::text AS e FROM session WHERE token = '${token}'`,
    z.object({ e: z.string() }),
  );
  return row?.e;
}

// ---- Session read ----------------------------------------------------------------------------

test('AN-17 AN-41 a stored session authenticates its own user, whatever else the caller sends', async () => {
  const { jar } = await github.signIn({ id: 301, email: 'a301@example.test' });
  const other = await github.signIn({ id: 302, email: 'a302@example.test' });
  const [{ id } = { id: '' }] = await rowsOf(
    `SELECT user_id id FROM account WHERE account_id = '301'`,
    z.object({ id: z.string() }),
  );
  const otherRead = await read(other.jar);
  assert.ok(otherRead.kind === 'authenticated');
  const result = await read(jar, {
    'x-user-id': otherRead.user.id,
    'x-offscreen-owner': otherRead.user.ownerTag,
    authorization: `Bearer ${tokenOf(other.jar)}`,
  });
  assert.ok(result.kind === 'authenticated');
  assert.equal(result.user.id, id);
  assert.equal(result.user.email, 'a301@example.test');
});

test('AN-18 an unknown, an expired and a revoked session are unauthenticated', async () => {
  const { jar } = await github.signIn({ id: 303, email: 'a303@example.test' });
  const token = tokenOf(jar);
  const unauthenticated = { kind: 'unauthenticated' };
  assert.deepEqual(await read(Jar.with('unknown.signature')), unauthenticated);
  await sql(
    `UPDATE session SET expires_at = now() - interval '1 second' WHERE token = '${token}'`,
  );
  assert.deepEqual(await read(jar), unauthenticated);
  const revoked = await github.signIn({ id: 303, email: 'a303@example.test' });
  await sql(`DELETE FROM session WHERE token = '${tokenOf(revoked.jar)}'`);
  assert.deepEqual(await read(revoked.jar), unauthenticated);
});

test.each([
  {
    way: 'resolveSession',
    refuses: async (jar: Jar) => {
      assert.deepEqual(await read(jar), { kind: 'unauthenticated' });
    },
  },
  {
    way: 'the handler reading the session',
    refuses: async (jar: Jar) => {
      const response = await github.call('/get-session', {
        headers: { cookie: jar.header() },
      });
      assert.equal(await response.json(), null);
    },
  },
  {
    way: 'the handler listing the sessions',
    refuses: async (jar: Jar) => {
      const response = await github.call('/list-sessions', {
        headers: { cookie: jar.header() },
      });
      assert.equal(response.status, 401);
    },
  },
])(
  'AN-18 an expired session whose row is still stored is refused by $way',
  async ({ refuses }) => {
    const { jar } = await github.signIn({
      id: 304,
      email: 'a304@example.test',
    });
    const token = tokenOf(jar);
    await sql(
      `UPDATE session SET expires_at = now() - interval '1 second' WHERE token = '${token}'`,
    );
    assert.equal(await sessions(token), 1);

    await refuses(jar);
  },
);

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
    assert.equal((await read(jar, {}, on)).kind, 'authenticated');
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
  assert.equal((await read(jar, {}, replica)).kind, 'unauthenticated');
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
  assert.match(cleared ?? '', /Max-Age=0/i);
  assert.equal(await sessions(token), 0);
  assert.equal((await read(old)).kind, 'unauthenticated');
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
  assert.equal((await read(other.jar)).kind, 'authenticated');
  assert.equal(await sessions(tokenOf(other.jar)), 1);
});
