// Instances over a scripted store, for refusals and answers that need no real store: they happen
// before the store is read, or when it cannot answer. The flows against a real store are in
// test/integration.
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { scriptedDatabase } from '@offscreen/db/testing';
import { APIError } from 'better-auth/api';
import { createAuthnServices } from '../../src/authn.module.js';

export const config = {
  origin: 'http://localhost:3000',
  secret: 'refusals-test-placeholder-secret-123456',
  githubClientId: 'client-id',
  githubClientSecret: 'client-secret',
};
export const TOKEN = 'unknown-session-token';

/** An instance whose store must not be read. */
export const unread = () => createAuthnServices(scriptedDatabase().db, config);

/** An instance whose store fails the read of the cookie's session. */
export const storeDown = () =>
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
export const signedCookie = (secret = config.secret) => {
  const signature = createHmac('sha256', secret).update(TOKEN).digest('base64');
  return `better-auth.session_token=${encodeURIComponent(`${TOKEN}.${signature}`)}`;
};

export async function refusal(promise: Promise<unknown>) {
  try {
    await promise;
  } catch (error) {
    assert.ok(error instanceof APIError);
    return error;
  }
  return assert.fail('the request was not refused');
}
