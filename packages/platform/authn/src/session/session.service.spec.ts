import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { APIError } from 'better-auth/api';
import {
  config,
  refusal,
  signedCookie,
  storeDown,
  unread,
} from '../../test/fixtures/instance.js';
import { deriveOwnerTag, deriveOwnerTagKey } from './owner-tag.rules.js';
import { SessionRepository } from './session.repository.js';
import { SessionService } from './session.service.js';
import type { SessionSource } from './session.types.js';

// What a real store cannot produce: an unexpected SDK failure, a user that does not fit the
// projection, and a read that must not touch the store at all. Reads against a real store are in
// test/integration.
const key = deriveOwnerTagKey('session-test-placeholder-secret-1234567');
const headers = new Headers({ cookie: 'session=1' });

type Api = SessionSource['api'];
const found = {
  user: { id: 'u1', name: 'Ada', email: 'ada@example.com' },
  session: { id: 's1', token: 'session-token' },
};

function sessionsOver(
  api: Partial<Api>,
  database = scriptedDatabase().db,
): SessionService {
  return new SessionService(
    () => ({
      api: {
        getSession: () => Promise.resolve(found),
        revokeSession: () => Promise.resolve({ status: false }),
        ...api,
      },
      ownerTagKey: key,
    }),
    new SessionRepository(database),
  );
}
const sessionsReturning = (getSession: Api['getSession']) =>
  sessionsOver({ getSession });

test('AN-19 AN-18 the read answers unavailable when the store cannot answer and unauthenticated without a cookie', async () => {
  const cookie = new Headers({ cookie: signedCookie() });
  assert.deepEqual(await storeDown().sessions.resolveSession(cookie), {
    status: 'unavailable',
  });
  assert.deepEqual(await unread().sessions.resolveSession(new Headers()), {
    status: 'unauthenticated',
  });
});

test('AN-18 a cookie whose signature fails is unauthenticated and the store is not read', async () => {
  const forged = new Headers({
    cookie: signedCookie(`${config.secret}-other`),
  });
  assert.deepEqual(await unread().sessions.resolveSession(forged), {
    status: 'unauthenticated',
  });
});

test('AN-17 AN-18 a session read answers authenticated for a session and unauthenticated for none', async () => {
  assert.deepEqual(
    await sessionsReturning(() => Promise.resolve(null)).resolveSession(
      new Headers(),
    ),
    { status: 'unauthenticated' },
  );
  const read = await sessionsOver({}).resolveSession(new Headers());
  assert.ok(read.status === 'authenticated');
  assert.equal(read.actor.userId, 'u1');
});

test('AN-20 an unexpected failure or a user that does not fit the projection rejects', async () => {
  await assert.rejects(
    sessionsReturning(() => Promise.reject(new Error('boom'))).resolveSession(
      headers,
    ),
    { message: 'boom' },
  );
  await assert.rejects(
    sessionsReturning(() =>
      Promise.resolve({
        user: { id: '', name: 'n', email: 'e' },
        session: { id: 's', token: 't' },
      }),
    ).resolveSession(headers),
  );
});

test('AN-19 AN-20 only the failure to get a session is unavailable; another API error rejects', async () => {
  const failing = (code: string) =>
    sessionsReturning(() =>
      Promise.reject(new APIError('INTERNAL_SERVER_ERROR', { code })),
    ).resolveSession(headers);
  assert.deepEqual(await failing('FAILED_TO_GET_SESSION'), {
    status: 'unavailable',
  });
  await assert.rejects(failing('SOMETHING_ELSE'), APIError);
  // The same code on an error that is not the SDK's is not the SDK saying its store is down.
  await assert.rejects(
    sessionsReturning(() =>
      Promise.reject(
        Object.assign(new Error('x'), {
          body: { code: 'FAILED_TO_GET_SESSION' },
        }),
      ),
    ).resolveSession(headers),
    { message: 'x' },
  );
});

test('AN-21 AN-41 every read asks the database for the caller headers, with no cache and no refresh', async () => {
  const asked: unknown[] = [];
  const sessions = sessionsReturning((input) => {
    asked.push(input);
    return Promise.resolve(found);
  });
  await sessions.resolveSession(headers);
  await sessions.resolveSession(headers);
  const read = {
    headers,
    query: { disableCookieCache: true, disableRefresh: true },
  };
  assert.deepEqual(asked, [read, read]);
});

test('AN-22 the projection is exactly id, name, email and tag', async () => {
  const result = await sessionsReturning(() =>
    Promise.resolve({
      user: { id: 'u1', name: 'Ada', email: 'ada@example.com', image: 'x' },
      session: { id: 's1', token: 'secret-token' },
    }),
  ).resolveSession(headers);
  assert.ok(result.status === 'authenticated');
  assert.deepEqual(result.user, {
    id: 'u1',
    name: 'Ada',
    email: 'ada@example.com',
    ownerTag: deriveOwnerTag(key, 'u1', 's1'),
  });
  const serialized = JSON.stringify(result);
  assert.ok(!serialized.includes('secret-token'));
  assert.ok(!serialized.includes('"s1"'));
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

test('AN-28 missing headers, a failed lookup, a failed deletion and an unconfirmed one each answer 503', async () => {
  const failures: [string, SessionService, Headers | undefined][] = [
    ['no headers', sessionsOver({}), undefined],
    [
      'lookup fails',
      sessionsReturning(() => Promise.reject(new Error('down'))),
      headers,
    ],
    [
      'deletion fails',
      sessionsOver({
        revokeSession: () => Promise.reject(new Error('down')),
      }),
      headers,
    ],
    ['not confirmed', sessionsOver({}), headers],
  ];
  for (const [name, sessions, given] of failures) {
    const error = await refusal(sessions.revokeCurrentSession(given));
    assert.equal(error.statusCode, 503, name);
    assert.equal(error.body?.code, 'SIGN_OUT_UNAVAILABLE', name);
  }
});

test('AN-26 AN-29 a sign-out revokes the session it carries, by the token the server resolved', async () => {
  const revoked: unknown[] = [];
  const sessions = sessionsOver({
    revokeSession: (input) => {
      revoked.push(input);
      return Promise.resolve({ status: true });
    },
  });
  await sessions.revokeCurrentSession(headers);
  assert.deepEqual(revoked, [{ headers, body: { token: 'session-token' } }]);
});

test('AN-27 a sign-out that carries no session succeeds and revokes nothing', async () => {
  let revocations = 0;
  const sessions = sessionsOver({
    getSession: () => Promise.resolve(null),
    revokeSession: () => {
      revocations += 1;
      return Promise.resolve({ status: false });
    },
  });
  await assert.doesNotReject(sessions.revokeCurrentSession(headers));
  assert.equal(revocations, 0);
});

test('AN-51 removing expired sessions deletes from the session table and reports a store failure', async () => {
  const { db, queries } = scriptedDatabase([
    { statement: 'delete from "session" where "session"."expires_at" < $1' },
  ]);
  await sessionsOver({}, db).removeExpiredSessions();
  assert.equal(queries().length, 1);
  const failure = new Error('the store cannot answer');
  await assert.rejects(
    sessionsOver(
      {},
      scriptedDatabase([{ statement: 'delete from', answer: failure }]).db,
    ).removeExpiredSessions(),
    (error: Error) => error.cause === failure,
  );
});

// (not built) Display settings: the projection carries them, and Authn stores and updates them.
test(
  'AN-22 AN-54 the projection carries the user display settings',
  { todo: 'AN-54 is not built' },
  async () => {
    const result = await sessionsOver({}).resolveSession(headers);
    assert.ok(result.status === 'authenticated');
    assert.ok('settings' in result.user);
  },
);
test('AN-55 an update stores exactly the given settings for the actor only', {
  todo: 'AN-55 is not built',
});
test('AN-56 an update outside the allowed settings changes nothing', {
  todo: 'AN-56 is not built',
});
test('AN-57 display settings are removed with their user', {
  todo: 'AN-57 is not built',
});
