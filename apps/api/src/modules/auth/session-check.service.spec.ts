import assert from 'node:assert/strict';
import { test } from 'vitest';
import { SessionService, deriveOwnerTag } from '@offscreen/authn';
import { stub } from '../../../test/fixtures/stub.js';
import { AuthOperations } from './auth-operations.state.js';
import {
  SessionCheckService,
  type AuthenticatedRequest,
} from './session-check.service.js';

type Resolution = Awaited<ReturnType<SessionService['resolveSession']>>;

const authenticated = (id: string, ownerTag: string): Resolution => ({
  kind: 'authenticated',
  user: {
    id,
    name: 'Ada',
    email: 'ada@example.com',
    ownerTag,
    accountTag: 'a',
  },
});

function checking(headers: AuthenticatedRequest['headers']) {
  const seen: [string, string][][] = [];
  const session = { now: authenticated('u', 't') };
  const operations = new AuthOperations();
  const checks = new SessionCheckService(
    stub<SessionService>({
      resolveSession: (sent: Headers) => {
        seen.push([...sent]);
        return Promise.resolve(session.now);
      },
    }),
    operations,
  );
  const request = stub<AuthenticatedRequest>({
    headers,
    user: {
      id: 'u',
      name: 'Ada',
      email: 'ada@example.com',
      ownerTag: 't',
      accountTag: 'a',
    },
  });
  return { checks, request, seen, session, operations };
}

test('API-18 API-20 API-25 a session is looked up by cookie alone and rechecked against the opener', async () => {
  const { checks, request, seen, session } = checking({
    cookie: 'c=1',
    authorization: 'Bearer x',
  });
  const recheck = checks.recheck(request);
  assert.equal(await recheck(), 'current');
  session.now = authenticated('u', 'other');
  assert.equal(await recheck(), 'changed');
  session.now = { kind: 'unavailable' };
  assert.equal(await recheck(), 'unavailable');
  assert.deepEqual(seen[0], [['cookie', 'c=1']]);
});

test('API-25 another user or no session no longer stands', async () => {
  const { checks, request, session } = checking({ cookie: 'c=1' });
  const recheck = checks.recheck(request);
  session.now = authenticated('other', 't');
  assert.equal(await recheck(), 'changed');
  session.now = { kind: 'unauthenticated' };
  assert.equal(await recheck(), 'unauthenticated');
});

test('API-20 a request without a cookie sends no header at all', async () => {
  const { checks, request, seen } = checking({ authorization: 'Bearer x' });
  await checks.lookUp(request);
  assert.deepEqual(seen, [[]]);
});

test('API-58 a lookup is admitted work, refused once shutdown begins', () => {
  const { checks, request, seen, operations } = checking({ cookie: 'c=1' });
  operations.beforeApplicationShutdown();
  assert.throws(() => checks.lookUp(request), { status: 503 });
  assert.deepEqual(seen, []);
});

test('API-18 API-25 the session of an account that closed is unauthenticated at its recheck, as an Admin change asks it', async () => {
  const { checks, request, session } = checking({ cookie: 'c=1' });
  const recheck = checks.recheck(request);
  const closed = authenticated('u', 't');
  assert.ok(closed.kind === 'authenticated');
  session.now = {
    kind: 'closed',
    user: closed.user,
    sessionId: 's',
    closedAt: new Date(0),
    restorableUntil: new Date(0),
  };
  assert.equal(await recheck(), 'unauthenticated');
});

test('API-140 as a condition, an ended or another session is a no, and a lookup without an answer fails', async () => {
  const { checks, request, session } = checking({ cookie: 'c=1' });
  const stands = checks.stillStands(request);

  const current = await stands();
  session.now = { kind: 'unauthenticated' };
  const ended = await stands();
  session.now = authenticated('u', 'another');
  const another = await stands();
  session.now = { kind: 'unavailable' };

  assert.deepEqual([current, ended, another], [true, false, false]);
  await assert.rejects(stands(), /the session could not be looked up/);
});

test('API-18 API-25 API-140 an account that closes is a no for its open stream', async () => {
  type Source = ReturnType<ConstructorParameters<typeof SessionService>[0]>;
  const key = Buffer.alloc(32, 1);
  const found = {
    user: { id: 'u', name: 'Ada', email: 'ada@example.com' },
    session: { id: 's', token: 't' },
  };
  const account = { closed: false };
  const sessions = new SessionService(
    () =>
      stub<Source>({
        api: stub<Source['api']>({
          getSession: () => Promise.resolve(found),
        }),
        ownerTagKey: key,
        accountTagKey: key,
      }),
    {
      readClosedAt: () =>
        Promise.resolve(account.closed ? new Date() : undefined),
    },
    { warn: () => undefined },
  );
  const request = stub<AuthenticatedRequest>({
    headers: { cookie: 'c=1' },
    user: {
      ...found.user,
      ownerTag: deriveOwnerTag(key, { userId: 'u', sessionId: 's' }),
      accountTag: 'a',
    },
  });
  const stands = new SessionCheckService(
    sessions,
    new AuthOperations(),
  ).stillStands(request);

  const open = await stands();
  account.closed = true;
  const closed = await stands();

  assert.deepEqual([open, closed], [true, false]);
});
