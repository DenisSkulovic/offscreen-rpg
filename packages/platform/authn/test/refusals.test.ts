// Refusals and answers that need no real store: they happen before the store is read, or when it
// cannot answer. The flows against a real store are in test/integration.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createHmac } from 'node:crypto';
import { scriptedDatabase } from '@offscreen/db/testing';
import { APIError, SessionService, createAuthnServices } from '../src/index.js';
import { SessionRepository } from '../src/session/session.repository.js';
import type { SessionSource } from '../src/session/session.types.js';

const config = {
  origin: 'http://localhost:3000',
  secret: 'refusals-test-placeholder-secret-123456',
  githubClientId: 'client-id',
  githubClientSecret: 'client-secret',
};
const TOKEN = 'unknown-session-token';
/** An instance whose store must not be read. */
const unread = () => createAuthnServices(scriptedDatabase().db, config);
/** An instance whose store fails the read of the cookie's session. */
const storeDown = () =>
  createAuthnServices(
    scriptedDatabase([
      {
        statement: 'from "session" where "session"."token" = $1',
        values: [TOKEN],
        answer: new Error('the store cannot answer'),
      },
    ]).db,
    config,
  );
/** A cookie the instance accepts as correctly signed, for a session the store never answers for. */
const signedCookie = () => {
  const signature = createHmac('sha256', config.secret)
    .update(TOKEN)
    .digest('base64');
  return `better-auth.session_token=${encodeURIComponent(`${TOKEN}.${signature}`)}`;
};

async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof APIError);
    return error;
  }
  return assert.fail('the request was not refused');
}

test('AN-8 a start request with caller-chosen OAuth inputs is refused with 400 before any store read', async () => {
  for (const field of [
    'scopes',
    'additionalParams',
    'loginHint',
    'idToken',
    'additionalData',
  ]) {
    const error = await refusal(
      unread().auth.api.signInSocial({
        body: { provider: 'github', [field]: 'x' },
        headers: new Headers({ origin: config.origin }),
      }),
    );
    assert.equal(error.statusCode, 400);
    assert.equal(error.body?.code, 'SIGN_IN_PARAMETER_REFUSED');
  }
});

test('AN-9 a callback URL that cannot be sent as a Location header is refused with 400 INVALID_REDIRECT_URL', async () => {
  for (const field of [
    'callbackURL',
    'newUserCallbackURL',
    'errorCallbackURL',
  ]) {
    const error = await refusal(
      unread().auth.api.signInSocial({
        body: {
          provider: 'github',
          [field]: '/ok\r\nSet-Cookie: x=1',
        },
        headers: new Headers({ origin: config.origin }),
      }),
    );
    assert.equal(error.statusCode, 400);
    assert.equal(error.body?.code, 'INVALID_REDIRECT_URL');
  }
});

test('AN-28 a sign-out whose session cannot be confirmed revoked answers 503 SIGN_OUT_UNAVAILABLE', async () => {
  const down = await refusal(
    storeDown().auth.api.signOut({
      headers: new Headers({
        origin: config.origin,
        cookie: signedCookie(),
      }),
    }),
  );
  assert.equal(down.statusCode, 503);
  assert.equal(down.body?.code, 'SIGN_OUT_UNAVAILABLE');
});

test('AN-19 AN-18 the read answers unavailable when the store cannot answer and unauthenticated without a cookie', async () => {
  const cookie = new Headers({ cookie: signedCookie() });
  assert.deepEqual(await storeDown().sessions.resolveSession(cookie), {
    status: 'unavailable',
  });
  assert.deepEqual(await unread().sessions.resolveSession(new Headers()), {
    status: 'unauthenticated',
  });
});

test('AN-17 AN-18 a session read answers authenticated for a session and unauthenticated for none', async () => {
  const sessions = (
    session: Awaited<ReturnType<SessionSource['api']['getSession']>>,
  ) =>
    new SessionService(
      () => ({
        ownerTagKey: unread().auth.ownerTagKey,
        api: {
          getSession: () => Promise.resolve(session),
          revokeSession: () => Promise.resolve({ status: false }),
        },
      }),
      new SessionRepository(scriptedDatabase().db),
    );
  assert.deepEqual(await sessions(null).resolveSession(new Headers()), {
    status: 'unauthenticated',
  });
  const read = await sessions({
    user: { id: 'u1', name: 'Ada', email: 'ada@example.com' },
    session: { id: 's1', token: 'session-token' },
  }).resolveSession(new Headers());
  assert.ok(read.status === 'authenticated');
  assert.equal(read.actor.userId, 'u1');
});
