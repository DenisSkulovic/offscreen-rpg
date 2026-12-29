import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { AdminOperationsService } from '@offscreen/admin';
import { declared } from '../../../test/fixtures/controller-route.js';
import { operations } from '../../../test/fixtures/controller-replies.js';
import {
  USER,
  sessionCheck,
} from '../../../test/fixtures/controller-session.js';
import { stub } from '../../../test/fixtures/stub.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { AdminController } from './admin.controller.js';

const COMMAND = '22222222-2222-4222-8222-222222222222';
const SPENDING = {
  mode: 'live',
  cursor: { source: 'src', provider: null, item: null },
} as const;
const ACCOUNTS = {
  cursor: { spentTodayMicrousd: '0', userId: 'user-0' },
};
const ALLOWANCE = {
  mode: 'live',
  accountId: null,
  expectedVersion: null,
  limitMicrousd: '1000000',
  reason: 'local development',
} as const;
const PLATFORM = { frozen: true, expectedVersion: null, reason: 'stop' };
const FREEZE = {
  ...PLATFORM,
  accountId: '33333333-3333-4333-8333-333333333333',
};
// What a body cannot smuggle past the path.
const FORGED = {
  targetUserId: 'someone-else',
  commandId: '44444444-4444-4444-8444-444444444444',
  actorId: 'someone-else',
};

interface Route {
  name: string;
  operation: keyof AdminOperationsService;
  call: (
    admin: AdminController,
    request: AuthenticatedRequest,
  ) => Promise<unknown>;
  /** What the operation receives after the caller. */
  input: unknown[];
}

const ROUTES: Route[] = [
  { name: 'me', operation: 'me', call: (a, r) => a.me(r), input: [] },
  {
    name: 'accounts',
    operation: 'listAccounts',
    call: (a, r) => a.accounts(r),
    input: [],
  },
  {
    name: 'account',
    operation: 'readAccount',
    call: (a, r) => a.account(r, 'user-2'),
    input: ['user-2'],
  },
  {
    name: 'usage',
    operation: 'readUsage',
    call: (a, r) => a.usage(r, 'user-2'),
    input: ['user-2'],
  },
  {
    name: 'spending',
    operation: 'readSpending',
    call: (a, r) => a.spending(r, 'user-2', SPENDING),
    input: ['user-2', SPENDING],
  },
  {
    name: 'usageAccounts',
    operation: 'listUsageAccounts',
    call: (a, r) => a.usageAccounts(r, ACCOUNTS),
    input: [ACCOUNTS],
  },
  {
    name: 'freeze',
    operation: 'readFreeze',
    call: (a, r) => a.freeze(r, 'user-2'),
    input: ['user-2'],
  },
  {
    name: 'platformFreeze',
    operation: 'readPlatformFreeze',
    call: (a, r) => a.platformFreeze(r),
    input: [],
  },
  {
    name: 'setAllowance',
    operation: 'setAllowance',
    call: (a, r) =>
      a.setAllowance(r, 'user-2', COMMAND, { ...ALLOWANCE, ...FORGED }),
    input: [
      {
        ...ALLOWANCE,
        ...FORGED,
        targetUserId: 'user-2',
        commandId: COMMAND,
      },
    ],
  },
  {
    name: 'setFreeze',
    operation: 'setFreeze',
    call: (a, r) => a.setFreeze(r, 'user-2', COMMAND, { ...FREEZE, ...FORGED }),
    input: [
      { ...FREEZE, ...FORGED, targetUserId: 'user-2', commandId: COMMAND },
    ],
  },
  {
    name: 'setPlatformFreeze',
    operation: 'setPlatformFreeze',
    call: (a, r) => a.setPlatformFreeze(r, COMMAND, { ...PLATFORM, ...FORGED }),
    input: [{ ...PLATFORM, ...FORGED, commandId: COMMAND }],
  },
];

function staff() {
  const { calls, reply, later } = operations();
  const { checks, session } = sessionCheck();
  const controller = new AdminController(
    stub<AdminOperationsService>(
      Object.fromEntries(
        ROUTES.map(({ operation }) => [operation, later(operation)]),
      ),
    ),
    checks,
  );
  // The stub refuses a read of the body or the query: the actor is the session's user.
  const request = stub<AuthenticatedRequest>({ user: USER, headers: {} });
  return { controller, request, calls, reply, session };
}

test('API-1 API-14 API-20 each staff route calls its operation with the session user and the path over the body', async () => {
  for (const route of ROUTES) {
    const { controller, request, calls, reply } = staff();
    const value = { route: route.name };
    reply.value = { ok: true, value };
    assert.equal(await route.call(controller, request), value, route.name);
    const [operation, caller, ...input] = calls[0] ?? [];
    assert.equal(calls.length, 1, route.name);
    assert.equal(operation, route.operation);
    assert.ok(
      typeof caller === 'object' && caller !== null && 'actorId' in caller,
    );
    assert.equal(caller.actorId, 'user-1', route.name);
    assert.deepEqual(input, route.input, route.name);
  }
});

test('API-21 API-41 every staff route throws the refusal its operation returns', async () => {
  for (const route of ROUTES) {
    const { controller, request, reply } = staff();
    reply.value = { ok: false, code: 'forbidden' };
    await assert.rejects(route.call(controller, request), (error) => {
      assert.ok(error instanceof RefusalError, route.name);
      assert.equal(error.code, 'forbidden');
      return true;
    });
  }
});

test("API-25 Admin is handed a fresh look at the request's own session", async () => {
  const { controller, request, calls, reply, session } = staff();
  reply.value = { ok: true, value: {} };
  await controller.me(request);
  const caller = calls[0]?.[1];
  assert.ok(isCaller(caller));
  assert.equal(session.lookups, 0);
  assert.equal(await caller.recheckSession(), 'current');
  session.now = { kind: 'unauthenticated' };
  assert.equal(await caller.recheckSession(), 'unauthenticated');
  session.now = {
    kind: 'authenticated',
    user: { ...USER, ownerTag: 'another-session', accountTag: 'a' },
  };
  assert.equal(await caller.recheckSession(), 'changed');
});

const isCaller = (
  value: unknown,
): value is { recheckSession: () => Promise<string> } =>
  typeof value === 'object' && value !== null && 'recheckSession' in value;

test('API-23 every staff route also requires the owner tag', () => {
  for (const { name } of ROUTES) {
    assert.deepEqual(
      declared(AdminController, name).guards,
      ['OwnerTagGuard'],
      name,
    );
  }
});
