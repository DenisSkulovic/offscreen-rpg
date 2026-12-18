// Session reads and sign-out through the instance, over real PostgreSQL.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { z } from 'zod';
import { createAuth, resolveSession } from '../../src/index.js';
import {
  Jar,
  SESSION_COOKIE,
  captureOutput,
  client,
  instance,
  sessionCookieSet,
  sessions,
  codeOf,
  rowsOf,
  sql,
  tokenOf,
  unreachableStore,
  useNativeStore,
  CONFIG,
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
) => resolveSession(on, new Headers({ cookie: jar.header(), ...extra }));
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

test('AN-18 no cookie, a forged signature, and an unknown, expired or revoked session are unauthenticated', async () => {
  const { jar } = await github.signIn({ id: 303, email: 'a303@example.test' });
  const token = tokenOf(jar);
  const unauthenticated = { status: 'unauthenticated' };
  assert.deepEqual(await read(new Jar()), unauthenticated);
  assert.deepEqual(
    await read(Jar.with(`${token}.forgedsignature`)),
    unauthenticated,
  );
  assert.deepEqual(await read(Jar.with('unknown.signature')), unauthenticated);
  await sql(
    `UPDATE session SET expires_at = now() - interval '1 second' WHERE token = '${token}'`,
  );
  assert.deepEqual(await read(jar), unauthenticated);
  const revoked = await github.signIn({ id: 303, email: 'a303@example.test' });
  await sql(`DELETE FROM session WHERE token = '${tokenOf(revoked.jar)}'`);
  assert.deepEqual(await read(revoked.jar), unauthenticated);
});

test('AN-19 an unreachable store is unavailable', async () => {
  const { jar } = await github.signIn({ id: 304, email: 'a304@example.test' });
  const down = createAuth(unreachableStore().db, CONFIG);
  assert.deepEqual(await read(jar, {}, down), { status: 'unavailable' });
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

test('AN-27 sign-out with no, an unknown or an expired session succeeds and clears the cookie', async () => {
  assert.equal((await github.signOut(new Jar())).status, 200);
  const unknown = await github.signOut(Jar.with('unknown.signature'));
  assert.equal(unknown.status, 200);
  assert.ok(sessionCookieSet(unknown));
  const { jar } = await github.signIn({ id: 307, email: 'a307@example.test' });
  await sql(
    `UPDATE session SET expires_at = now() - interval '1 second' WHERE token = '${tokenOf(jar)}'`,
  );
  const expired = await github.signOut(jar);
  assert.equal(expired.status, 200);
  assert.ok(sessionCookieSet(expired));
});

test('AN-28 AN-44 an unconfirmed deletion answers 503 and keeps the cookie and the session; a retry succeeds', async () => {
  await sql(`CREATE OR REPLACE FUNCTION hold_session() RETURNS trigger LANGUAGE plpgsql AS $$
    BEGIN
      IF OLD.user_agent = 'raise' THEN RAISE EXCEPTION 'injected-revocation-failure'; END IF;
      IF OLD.user_agent = 'suppress' THEN RETURN NULL; END IF;
      RETURN OLD;
    END $$`);
  await sql(
    'CREATE TRIGGER hold_session BEFORE DELETE ON session FOR EACH ROW EXECUTE FUNCTION hold_session()',
  );
  const faults = [
    {
      name: 'deletion raises',
      on: (token: string) =>
        `UPDATE session SET user_agent = 'raise' WHERE token = '${token}'`,
      off: (token: string) =>
        `UPDATE session SET user_agent = NULL WHERE token = '${token}'`,
    },
    {
      name: 'deletion suppressed',
      on: (token: string) =>
        `UPDATE session SET user_agent = 'suppress' WHERE token = '${token}'`,
      off: (token: string) =>
        `UPDATE session SET user_agent = NULL WHERE token = '${token}'`,
    },
    {
      name: 'lookup fails',
      on: () => 'REVOKE SELECT ON session FROM game_runtime',
      off: () => 'GRANT SELECT ON session TO game_runtime',
    },
  ];
  try {
    for (const fault of faults) {
      const { jar } = await github.signIn({
        id: 308,
        email: 'a308@example.test',
      });
      const token = tokenOf(jar);
      await sql(fault.on(token));
      try {
        const { result: failed, output } = await captureOutput(() =>
          github.signOut(jar),
        );
        assert.equal(failed.status, 503, fault.name);
        assert.equal(await codeOf(failed), 'SIGN_OUT_UNAVAILABLE');
        assert.deepEqual(failed.headers.getSetCookie(), [], fault.name);
        assert.ok(!output.includes('injected-revocation-failure'));
      } finally {
        await sql(fault.off(token));
      }
      assert.equal(await sessions(token), 1, fault.name);
      assert.equal((await read(jar)).status, 'authenticated', fault.name);
      assert.equal(
        (await github.signOut(jar)).status,
        200,
        `${fault.name} retry`,
      );
      assert.equal(await sessions(token), 0);
    }
  } finally {
    await sql('DROP TRIGGER hold_session ON session');
  }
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

test('AN-30 a cookie-carrying sign-out from an untrusted or no origin is refused before anything is revoked', async () => {
  const { jar } = await github.signIn({ id: 310, email: 'a310@example.test' });
  const token = tokenOf(jar);
  for (const origin of ['https://evil.example', 'null']) {
    const response = await github.signOut(jar, { origin });
    assert.equal(response.status, 403, origin);
    assert.deepEqual(response.headers.getSetCookie(), []);
  }
  const noOrigin = await github.call('/sign-out', {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: jar.header() },
    body: '{}',
  });
  assert.equal(noOrigin.status, 403);
  assert.equal(await sessions(token), 1);
  assert.equal((await read(jar)).status, 'authenticated');
});
