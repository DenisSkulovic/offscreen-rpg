import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { AccountClosureService } from '@offscreen/authn';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { stub } from '../../../test/fixtures/stub.js';
import { AccountClosureController } from './account-closure.controller.js';
import type { AuthenticatedRequest } from './session-check.service.js';

const USER = {
  id: 'user-1',
  name: 'Ada',
  email: 'ada@example.com',
  ownerTag: 'tag',
  accountTag: 'account',
};
const CLOSED = stub<AuthenticatedRequest>({
  user: USER,
  closure: {
    sessionId: 'session-1',
    closedAt: new Date('2026-12-01T10:00:00.000Z'),
    restorableUntil: new Date('2026-12-31T10:00:00.000Z'),
  },
});
/** As the guard leaves the request of an open account. */
const OPEN = stub<AuthenticatedRequest>({ user: USER, closure: undefined });

function controller(outcome: 'restored' | 'expired' = 'restored') {
  const restored: unknown[] = [];
  const closures = stub<AccountClosureService>({
    restore: (userId: string, sessionId: string) => {
      restored.push([userId, sessionId]);
      return Promise.resolve(outcome);
    },
  });
  return { routes: new AccountClosureController(closures), restored };
}

const refused = (code: string) => (error: unknown) =>
  error instanceof RefusalError && error.code === code;

test('API-132 the closure of a closed account is read with its tags and both moments, without the user id', () => {
  assert.deepEqual(controller().routes.read(CLOSED), {
    name: 'Ada',
    email: 'ada@example.com',
    ownerTag: 'tag',
    accountTag: 'account',
    closedAt: '2026-12-01T10:00:00.000Z',
    restorableUntil: '2026-12-31T10:00:00.000Z',
  });
  assert.throws(() => controller().routes.read(OPEN), refused('not_available'));
});

test('API-132 a restore hands over the user and the asking session; of an open account it asks nothing', async () => {
  const { routes, restored } = controller();
  await routes.restore(CLOSED);
  await routes.restore(OPEN);
  assert.deepEqual(restored, [['user-1', 'session-1']]);
});

test('API-132 a restore that comes too late answers restore_expired', async () => {
  await assert.rejects(
    () => controller('expired').routes.restore(CLOSED),
    refused('restore_expired'),
  );
});
