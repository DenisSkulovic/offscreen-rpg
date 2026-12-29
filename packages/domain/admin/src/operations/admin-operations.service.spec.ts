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
  everyAccount,
  grant,
  ID,
} from '../../test/fixtures/operator.js';
import { accountRow } from '../../test/fixtures/usage-ledger.js';
import { AccountReadingService } from '../reading/account-reading.service.js';
import { SpendingControlService } from '../spending/spending-control.service.js';
import { AdminOperationsService } from './admin-operations.service.js';

const setup = (facts: StackFacts = {}) => {
  const stack = adminStack(facts);
  /** Milliseconds on the clock by which a wait for a turn is measured. */
  const clock = { at: 0 };
  const operations = new AdminOperationsService(
    new AccountReadingService(stack.access, stack.client, stack.users),
    new SpendingControlService(stack.access, stack.client, stack.log),
    stack.log,
    () => clock.at,
  );
  return { ...stack, operations, clock };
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
  // The account lookup, and nothing after it: no transaction is opened.
  assert.deepEqual(stack.usage.control(), []);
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

/** As many requests of one kind as may run or wait at once. */
const full = <T>(request: () => T) => Array.from({ length: 16 }, request);

test('AD-30 sixteen requests run at once, the next is refused, and a finished one frees its place', async () => {
  const { operations, caller, gates, flush, drain } = held();
  const running = full(() => operations.me(caller));
  assert.equal(gates.length, 16);
  assert.equal(code(await operations.me(caller)), 'unavailable');
  assert.equal(gates.length, 16, 'the refused request was not started');
  gates[0]?.();
  const [first] = running;
  assert.ok(first);
  assert.equal(code(await first), 'ok');
  const next = operations.me(caller);
  await flush();
  assert.equal(gates.length, 17);
  await drain([...running, next]);
  assert.ok((await Promise.all([...running, next])).every((one) => one.ok));
});

/** Operations whose session rechecks stay open, so that the requests admitted do too. */
function held() {
  const gates: (() => void)[] = [];
  const stack = setup({
    grants,
    ledger: { accounts: [accountRow('player')] },
  });
  const caller = {
    actorId: 'staff',
    recheckSession: () =>
      new Promise<'current'>((resolve) =>
        gates.push(() => {
          resolve('current');
        }),
      ),
  };
  const flush = () => new Promise((resolve) => setImmediate(resolve));
  /** Opens every gate, also the later ones, until all the requests have answered. */
  const drain = async (requests: Promise<unknown>[]) => {
    let opened = 0;
    // The later gates appear only as the requests before them end.
    const opening = setInterval(() => {
      for (; opened < gates.length; opened += 1) {
        gates[opened]?.();
      }
    });
    await Promise.all(requests);
    clearInterval(opening);
  };
  return { ...stack, caller, gates, flush, drain };
}

const figures = (
  operations: AdminOperationsService,
  caller: Parameters<AdminOperationsService['readUsage']>[0],
) => [
  operations.readUsage(caller, 'player'),
  operations.readSpending(caller, 'player', spending),
  operations.listUsageAccounts(caller, {}),
  operations.setAllowance(caller, allowance),
];

test('AD-74 reads of figures and allowance changes take turns, in the order of their arrival', async () => {
  const { operations, caller, gates, flush, drain, usage } = held();
  const running = figures(operations, caller);
  await flush();
  assert.equal(gates.length, 1, 'only the first is at work');
  assert.equal(usage.inserts('usage_limit').length, 0);
  for (const turn of [0, 1, 2]) {
    assert.equal(gates.length, turn + 1, 'the next starts as one ends');
    gates[turn]?.();
    await running[turn];
    await flush();
  }
  await drain(running);
  assert.equal(usage.inserts('usage_limit').length, 1);
});

test('AD-30 AD-74 a freeze waits for no figure read, and is not refused for any number of them', async () => {
  const { operations, caller, gates, flush, drain } = held();
  const running = full(() => operations.readUsage(caller, 'player'));
  assert.equal(
    code(await operations.readUsage(caller, 'player')),
    'unavailable',
  );
  const freezes = [
    operations.readFreeze(caller, 'player'),
    operations.readPlatformFreeze(caller),
    operations.setFreeze(caller, freeze),
    operations.setPlatformFreeze(caller, platform),
  ];
  await flush();
  assert.equal(gates.length, 5, 'one figure read and all four of the freeze');
  await drain([...running, ...freezes]);
});

test('AD-30 a freeze request is counted apart, so that it too has its limit', async () => {
  const { operations, caller, gates, flush, drain } = held();
  const running = full(() => operations.readFreeze(caller, 'player'));
  assert.equal(
    code(await operations.readPlatformFreeze(caller)),
    'unavailable',
  );
  const other = operations.me(caller);
  await flush();
  assert.equal(gates.length, 17);
  await drain([...running, other]);
});

test('AD-30 AD-74 both pages of four operators, opened at once, are all answered', async () => {
  const { operations, caller, drain } = held();
  const loads = [1, 2, 3, 4].flatMap(() => [
    operations.readAccount(caller, 'player'),
    operations.readUsage(caller, 'player'),
    operations.readFreeze(caller, 'player'),
    operations.listAccounts(caller),
    operations.listUsageAccounts(caller, {}),
    operations.readPlatformFreeze(caller),
  ]);
  await drain(loads);
  assert.deepEqual(
    (await Promise.all(loads)).map(code),
    loads.map(() => 'ok'),
  );
});

test('AD-30 what an operator may do is answered however many other requests wait', async () => {
  const { operations, caller, gates, flush, drain } = held();
  const running = [
    ...full(() => operations.readUsage(caller, 'player')),
    ...full(() => operations.readFreeze(caller, 'player')),
  ];
  const me = operations.me(caller);
  await flush();
  assert.equal(gates.length, 18, 'one figure read, the freeze reads and `me`');
  await drain([...running, me]);
  assert.equal(code(await me), 'ok');
});

test('AD-74 a turn that comes too late is refused, and its work is not started', async () => {
  const { operations, caller, gates, flush, drain, clock, usage } = held();
  const first = operations.readUsage(caller, 'player');
  const inTime = operations.readSpending(caller, 'player', spending);
  await flush();
  clock.at = 1;
  const late = operations.setAllowance(caller, allowance);
  clock.at = 10_000;
  gates[0]?.();
  await first;
  await flush();
  assert.equal(gates.length, 2, 'a wait of exactly the limit is in time');
  clock.at = 10_002;
  await drain([inTime]);
  assert.equal(code(await inTime), 'ok');
  assert.deepEqual(await late, { ok: false, code: 'unavailable' });
  assert.equal(usage.inserts('usage_limit').length, 0);
});

test('AD-54 shutdown refuses new requests and waits for the admitted ones', async () => {
  let finish = () => {
    void 0;
  };
  const blocked = new Promise<void>((resolve) => (finish = resolve));
  const { operations, caller, events } = setup({ authnBlocks: blocked });
  const running = full(() => operations.readAccount(caller, 'player'));
  assert.equal(code(await operations.listAccounts(caller)), 'unavailable');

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
