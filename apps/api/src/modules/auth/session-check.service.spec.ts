import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SessionService } from '@offscreen/authn';
import { stub } from '../../../test/fixtures/stub.js';
import { AuthOperations } from './auth-operations.state.js';
import {
  SessionCheckService,
  type AuthenticatedRequest,
} from './session-check.service.js';

type Resolution = Awaited<ReturnType<SessionService['resolveSession']>>;

const authenticated = (id: string, ownerTag: string): Resolution => ({
  status: 'authenticated',
  actor: { userId: id },
  user: { id, name: 'Ada', email: 'ada@example.com', ownerTag },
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
    user: { id: 'u', name: 'Ada', email: 'ada@example.com', ownerTag: 't' },
  });
  return { checks, request, seen, session, operations };
}

test('API-18 API-19 API-25 a session is looked up by cookie alone and rechecked against the opener', async () => {
  const { checks, request, seen, session } = checking({
    cookie: 'c=1',
    authorization: 'Bearer x',
  });
  const recheck = checks.recheck(request);
  const stands = checks.stillStands(request);
  assert.equal(await recheck(), 'current');
  assert.equal(await stands(), true);
  session.now = authenticated('u', 'other');
  assert.equal(await recheck(), 'changed');
  assert.equal(await stands(), false);
  session.now = { status: 'unavailable' };
  assert.equal(await recheck(), 'unavailable');
  assert.deepEqual(seen[0], [['cookie', 'c=1']]);
});

test('API-25 another user or no session no longer stands', async () => {
  const { checks, request, session } = checking({ cookie: 'c=1' });
  const recheck = checks.recheck(request);
  session.now = authenticated('other', 't');
  assert.equal(await recheck(), 'changed');
  session.now = { status: 'unauthenticated' };
  assert.equal(await recheck(), 'unauthenticated');
  assert.equal(await checks.stillStands(request)(), false);
});

test('API-19 a request without a cookie sends no header at all', async () => {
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
