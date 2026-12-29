import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  adminStack,
  type StackFacts,
} from '../../test/fixtures/admin-stack.js';
import {
  callerWith,
  code,
  COMMAND_ID,
  ENVIRONMENT,
  allOn,
  enter,
  everyAccount,
  grant,
  ID,
  NOW,
} from '../../test/fixtures/operator.js';
import { accountRow } from '../../test/fixtures/usage-ledger.js';
import { AccountReadingService } from '../reading/account-reading.service.js';
import { SpendingControlService } from '../spending/spending-control.service.js';
import { AdminOperationsService } from './admin-operations.service.js';

const setup = (facts: StackFacts = {}) => {
  const stack = adminStack(facts);
  const operations = new AdminOperationsService(
    new AccountReadingService(stack.access, stack.client, stack.users),
    new SpendingControlService(stack.access, stack.client, stack.log),
    stack.log,
  );
  return { ...stack, operations };
};

const platform = {
  commandId: COMMAND_ID,
  frozen: true,
  expectedVersion: null,
  reason: 'why',
};
const allowance = {
  targetUserId: 'player',
  commandId: COMMAND_ID,
  mode: 'live' as const,
  accountId: ID,
  expectedVersion: null,
  limitMicrousd: '1',
  reason: 'why',
};
const freeze = { ...platform, targetUserId: 'player', accountId: ID };
const cursor = { source: null, provider: null, item: null };
const spending = { mode: 'live' as const, cursor };

/** Every operation once, in the order of the report names below. */
const everyOperation = (
  operations: AdminOperationsService,
  caller = callerWith(),
) => [
  () => operations.me(caller),
  () => operations.listAccounts(caller),
  () => operations.readAccount(caller, 'player'),
  () => operations.readUsage(caller, 'player'),
  () => operations.readSpending(caller, 'player', spending),
  () => operations.setAllowance(caller, allowance),
  () => operations.listUsageAccounts(caller, {}),
  () => operations.readPlatformFreeze(caller),
  () => operations.readFreeze(caller, 'player'),
  () => operations.setFreeze(caller, freeze),
  () => operations.setPlatformFreeze(caller, platform),
];

const grants = [...everyAccount, grant('account.summary.read', 'player')];

test('AD-7 AD-8 AD-12 AD-16 AD-17 AD-43 every operation reaches its service and answers', async () => {
  const stack = setup({
    grants,
    ledger: { accounts: [accountRow('player')] },
  });
  const values: unknown[] = [];
  for (const operation of everyOperation(stack.operations, stack.caller)) {
    const result = await operation();
    assert.ok(result.ok);
    values.push(Object.keys(result.value));
  }
  assert.deepEqual(values, [
    ['environment', 'actions'],
    ['accounts', 'observedAt'],
    ['userId', 'name', 'createdAt', 'observedAt'],
    ['status', 'accountId', 'observedAt', 'modes'],
    ['status', 'observedAt', 'scopes', 'next'],
    ['status', 'version'],
    ['accounts', 'next', 'observedAt'],
    ['freeze', 'observedAt'],
    ['status', 'accountId', 'accountFreeze', 'platformFreeze', 'observedAt'],
    ['status', 'version'],
    ['status', 'version'],
  ]);
  assert.equal(ENVIRONMENT, stack.access.environment);
});

test('AD-19 AD-36 another signed-in user is refused every operation and learns nothing', async () => {
  const stack = setup({
    grants,
    ledger: { accounts: [accountRow('player')] },
  });
  const intruder = { ...stack.caller, actorId: 'intruder' };
  for (const operation of everyOperation(stack.operations, intruder)) {
    assert.deepEqual(await operation(), { ok: false, code: 'forbidden' });
  }
  assert.deepEqual(stack.events, []);
  assert.deepEqual(stack.queried, []);
  assert.deepEqual(stack.usage.statements, []);
});

test('AD-31 each operation that fails unexpectedly answers unavailable and is reported by its own name', async () => {
  const stack = setup({
    grants,
    now: () => {
      throw new Error('secret');
    },
  });
  for (const operation of everyOperation(stack.operations)) {
    assert.deepEqual(await operation(), { ok: false, code: 'unavailable' });
  }
  assert.deepEqual(
    stack.failures,
    [
      'me',
      'list-accounts',
      'read-account',
      'read-usage',
      'read-spending',
      'set-allowance',
      'list-usage-accounts',
      'read-freeze',
      'read-account-freeze',
      'set-freeze',
      'set-platform-freeze',
    ].map((name) => `${name} unknown`),
  );
});

test('AD-22 AD-31 a failed audit withholds reads and stops a change before Usage', async () => {
  const stack = setup({
    auditFails: true,
    ledger: {
      failing: [
        {
          statement: /clock_timestamp/,
          error: Object.assign(new Error('down'), { code: '08006' }),
        },
      ],
    },
  });
  const { operations, caller } = stack;
  for (const result of [
    await operations.listAccounts(caller),
    await operations.readAccount(caller, 'player'),
    await operations.readUsage(caller, 'player'),
    await operations.setAllowance(caller, allowance),
  ]) {
    assert.deepEqual(result, { ok: false, code: 'unavailable' });
  }
  // The Usage read fails first; the change stops at its audit row.
  assert.deepEqual(stack.failures, [
    'audit 57014',
    'audit 57014',
    'grant-check 08006',
    'audit 57014',
  ]);
  assert.deepEqual(stack.events, ['authn', 'authn', 'authn', 'authn']);
  // Only the read's grant check reached Usage's database.
  assert.deepEqual(stack.usage.control(), []);
  assert.equal(stack.usage.statements.length, 1);
});

test('AD-21 AD-22 a change is audited and rechecked before Usage is reached', async () => {
  const stack = setup({
    ledger: {
      failing: [
        {
          statement: /from "usage_account"/,
          error: Object.assign(new Error('down'), { code: '08006' }),
        },
      ],
    },
  });
  // Usage is down here, so the change stops before writing: nothing was saved.
  assert.deepEqual(
    await stack.operations.setAllowance(stack.caller, allowance),
    { ok: false, code: 'unavailable' },
  );
  assert.deepEqual(stack.events, ['authn', 'audit', 'session']);
  // The account lookup's transaction, and nothing after it.
  assert.deepEqual(stack.usage.control(), ['begin', 'rollback']);
  const row = stack.audit[0]?.[0];
  assert.ok(row);
  assert.equal(row.outcome, 'mutation-authorized');
  assert.equal(row.correlationId, COMMAND_ID);
  assert.deepEqual(stack.failures, ['account-lookup 08006']);
});

test('AD-69 a reporter that throws changes no answer', async () => {
  const stack = setup({ reportThrows: true, auditFails: true });
  assert.equal(
    code(await stack.operations.setAllowance(stack.caller, allowance)),
    'unavailable',
  );
  assert.deepEqual(stack.usage.statements, []);
});

test('AD-30 four requests run at once, the fifth is refused, and a finished one frees its place', async () => {
  const gates: (() => void)[] = [];
  const stack = setup({ grants: [enter, ...allOn('player')], now: () => NOW });
  const caller = {
    actorId: 'staff',
    recheckSession: () =>
      new Promise<'current'>((resolve) =>
        gates.push(() => {
          resolve('current');
        }),
      ),
  };
  const running = [1, 2, 3, 4].map(() => stack.operations.me(caller));
  assert.equal(gates.length, 4);
  assert.equal(code(await stack.operations.me(caller)), 'unavailable');
  assert.equal(gates.length, 4, 'the refused request was not started');
  gates[0]?.();
  const [first] = running;
  assert.ok(first);
  assert.equal(code(await first), 'ok');
  const next = stack.operations.me(caller);
  assert.equal(gates.length, 5);
  for (const open of gates) {
    open();
  }
  assert.ok((await Promise.all([...running, next])).every((one) => one.ok));
});

test('AD-54 shutdown refuses new requests and waits for the admitted ones', async () => {
  let finish = () => {
    void 0;
  };
  const blocked = new Promise<void>((resolve) => (finish = resolve));
  const { operations, caller, events } = setup({ authnBlocks: blocked });
  const running = [1, 2, 3, 4].map(() =>
    operations.readAccount(caller, 'player'),
  );
  assert.equal(code(await operations.me(caller)), 'unavailable');

  operations.stopAdmission();
  let drained = false;
  const settled = operations.settled().then(() => (drained = true));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(drained, false);
  assert.deepEqual(events, []);

  finish();
  await settled;
  assert.ok((await Promise.all(running)).every((result) => result.ok));
  assert.equal(code(await operations.me(caller)), 'unavailable');
});

test('AD-54 after stopping, even an idle service admits nothing', async () => {
  const stack = setup();
  await stack.operations.settled();
  stack.operations.stopAdmission();
  assert.equal(code(await stack.operations.me(stack.caller)), 'unavailable');
  assert.deepEqual(stack.events, []);
});
