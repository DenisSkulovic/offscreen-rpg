import assert from 'node:assert/strict';
import { test } from 'node:test';
import { APIError } from 'better-auth/api';
import { resolveSession } from '../src/session.js';
import { currentUserSchema } from '../src/schemas.js';

const headers = new Headers({ cookie: 'session=1' });
const authReturning = (getSession: () => Promise<unknown>) =>
  ({ api: { getSession } }) as unknown as Parameters<typeof resolveSession>[0];

test('a session resolves to the exact user projection and a minimal actor', async () => {
  const result = await resolveSession(
    authReturning(async () => ({
      user: { id: 'u1', name: 'Ada', email: 'ada@example.com', image: 'x' },
      session: { token: 'secret-token' },
    })),
    headers,
  );
  assert.deepEqual(result, {
    status: 'authenticated',
    actor: { userId: 'u1' },
    user: { id: 'u1', name: 'Ada', email: 'ada@example.com' },
  });
});

test('no session is unauthenticated', async () => {
  assert.deepEqual(
    await resolveSession(authReturning(async () => null), headers),
    { status: 'unauthenticated' },
  );
});

test('only the native storage failure is unavailable; anything else propagates', async () => {
  const native = APIError.from('INTERNAL_SERVER_ERROR', {
    code: 'FAILED_TO_GET_SESSION',
    message: 'Failed to get session',
  });
  assert.deepEqual(
    await resolveSession(authReturning(async () => Promise.reject(native)), headers),
    { status: 'unavailable' },
  );
  await assert.rejects(
    resolveSession(authReturning(async () => Promise.reject(new Error('boom'))), headers),
    { message: 'boom' },
  );
});

test('an invalid user projection fails closed', async () => {
  await assert.rejects(
    resolveSession(
      authReturning(async () => ({ user: { id: '', name: 'n', email: 'e' } })),
      headers,
    ),
  );
  assert.equal(currentUserSchema.safeParse({ id: 'u', name: 'n', email: 'e', x: 1 }).success, false);
});
