// Admin's Usage read and allowance change against a real database and the real Usage
// ledger. Needs DB_TEST_ADMIN_URL (see test/fixtures/database.ts).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { createAdministrationServices } from '@offscreen/usage/administration';
import type {
  AdminCaller,
  SessionCheck,
} from '../../src/access/admin-result.types.js';
import {
  createAdminLoginServices,
  createAdminServices,
} from '../../src/admin.module.js';
import type { AdminAction, AdminGrant } from '../../src/schemas/index.js';
import { createTestDatabase, type TestDatabase } from '../fixtures/database.js';

const ENVIRONMENT = 'offscreen-0123456789abcdef';
const DESIGNATION = '3f0c6a52-8d1e-4b7a-9c53-1a2b3c4d5e6f';
const FAR = '2999-01-01T00:00:00.000Z';

const usage = createAdministrationServices();
const { localSetup } = createAdminLoginServices();
let testDb: TestDatabase;
let accountId: string;

const grant = (
  action: AdminAction,
  resourceUserId: string | null,
  expiresAt = FAR,
): AdminGrant => ({
  designationId: DESIGNATION,
  actorUserId: 'staff',
  action,
  resourceUserId,
  environment: ENVIRONMENT,
  purpose: 'local-development-administration',
  expiresAt,
});

const allOn = (userId: string, expiresAt = FAR) => [
  grant('control.enter', null, expiresAt),
  grant('account.usage.read', userId, expiresAt),
  grant('account.allowance.set', userId, expiresAt),
];

/** Operations on the test database, with the real runtime and allowance localSetup. */
function operations({
  grants = [...allOn('player'), grant('account.usage.read', 'other')],
  now = () => new Date(),
} = {}) {
  return createAdminServices({
    db: testDb.db,
    usageDb: testDb.usageDb,
    environment: ENVIRONMENT,
    grants,
    now,
  });
}

const callerWith = (sessions: SessionCheck[] = []): AdminCaller => ({
  actorId: 'staff',
  recheckSession: () => Promise.resolve(sessions.shift() ?? 'current'),
});

const change = (extra: Record<string, unknown> = {}) => ({
  targetUserId: 'player',
  commandId: randomUUID(),
  mode: 'live' as const,
  accountId,
  expectedVersion: null as string | null,
  limitMicrousd: '5000000',
  reason: 'local development',
  ...extra,
});

/** Every account-scoped limit change, oldest first. */
const limitChanges = async () =>
  (
    await testDb.admin.query<{ mode: string; amount: string; version: number }>(
      `select l.mode, c.amount_microusd::text as amount, c.version
         from usage_limit_change c join usage_limit l on l.id = c.limit_id
        where l.account_id is not null
        order by c.version, l.mode`,
    )
  ).rows;

before(async () => {
  testDb = await createTestDatabase();
  await testDb.admin.query(
    `insert into "user" (id, name, email) values
       ('player', 'Player', 'player@example.test'),
       ('other', 'Other', 'other@example.test')`,
  );
  const opened = await usage.finance.financeTransaction(testDb.db, (tx, fin) =>
    usage.accounts.createAccount(tx, fin, 'player'),
  );
  assert.ok(opened.status === 'committed');
  const value = opened.value;
  assert.ok(value.status === 'account');
  accountId = value.accountId;
  // A platform limit in live mode only, set by the provisioning login.
  const platform = await usage.finance.financeTransaction(
    testDb.owner,
    (tx, fin) =>
      usage.limits.setLimit(tx, fin, {
        changeId: randomUUID(),
        mode: 'live',
        accountId: null,
        window: 'day',
        amountMicrousd: 7n,
        expectedVersion: null,
        operatorId: 'setup',
        reason: 'setup',
      }),
  );
  assert.equal(platform.status, 'committed');
});

after(async () => {
  await testDb.close();
});

test('a user without a Usage account is missingAccount, never zeros', async () => {
  const result = await operations().readUsage(callerWith(), 'other');
  assert.ok(result.ok);
  assert.equal(result.value.status, 'missingAccount');
});

test('AD-12 AD-13 AD-14 a change sets one mode lifetime limit, replays, and refuses stale or foreign input', async () => {
  const ops = operations();
  const caller = callerWith();
  const first = change();
  assert.deepEqual(await ops.setAllowance(caller, first), {
    ok: true,
    value: { status: 'applied', version: '1' },
  });
  // The identical command replays with the version it gave, and writes nothing.
  assert.deepEqual(await ops.setAllowance(caller, first), {
    ok: true,
    value: { status: 'sameCommand', version: '1' },
  });
  // Same command ID, other body.
  assert.deepEqual(
    await ops.setAllowance(caller, { ...first, limitMicrousd: '1' }),
    { ok: false, code: 'allowance_command_conflict' },
  );
  // A stale expected version is refused, never rebased.
  assert.deepEqual(await ops.setAllowance(caller, change()), {
    ok: false,
    code: 'allowance_revision_mismatch',
  });
  // An account ID that is not the target user's account.
  assert.deepEqual(
    await ops.setAllowance(caller, change({ accountId: randomUUID() })),
    { ok: false, code: 'allowance_unavailable' },
  );
  assert.deepEqual(await limitChanges(), [
    { mode: 'live', amount: '5000000', version: 1 },
  ]);

  // The figures: the live account limit, then the platform's; scripted untouched.
  const read = await ops.readUsage(caller, 'player');
  assert.ok(read.ok && read.value.status === 'account');
  assert.equal(read.value.accountId, accountId);
  assert.equal('enabled' in read.value, false);
  assert.deepEqual(read.value.modes.scripted, {
    limits: [],
    provisionalMicrousd: '0',
    spending: { scopes: [], next: null },
  });
  assert.deepEqual(
    read.value.modes.live.limits.map((l) => [
      l.payer,
      l.window,
      l.limitMicrousd,
      l.version,
    ]),
    [
      ['account', 'lifetime', '5000000', '1'],
      ['platform', 'day', '7', '1'],
    ],
  );
  assert.deepEqual(read.value.modes.live.limits[0], {
    payer: 'account',
    scope: { source: null, provider: null, item: null },
    window: 'lifetime',
    durationMinutes: null,
    limitMicrousd: '5000000',
    version: '1',
    periodStart: null,
    periodEnd: null,
    countedMicrousd: '0',
    settledMicrousd: '0',
    heldMicrousd: '0',
    remainingMicrousd: '5000000',
  });
});

test('AD-11 spending comes one page at a time, resumed from the last scope', async () => {
  await testDb.admin.query(
    `insert into usage_meter (id, mode, account_id, source, provider, item, settled_microusd, held_microusd)
     select gen_random_uuid(), 'scripted', $1, 'source-' || lpad(n::text, 2, '0'), null, null, n, 0
       from generate_series(1, 55) n`,
    [accountId],
  );
  const ops = operations();
  const first = await ops.readUsage(callerWith(), 'player');
  assert.ok(first.ok && first.value.status === 'account');
  const page = first.value.modes.scripted.spending;
  assert.equal(page.scopes.length, 50);
  assert.deepEqual(page.scopes[0], {
    scope: { source: 'source-01', provider: null, item: null },
    settledMicrousd: '1',
    heldMicrousd: '0',
  });
  assert.deepEqual(page.next, {
    source: 'source-50',
    provider: null,
    item: null,
  });
  assert.equal(first.value.modes.live.spending.next, null);

  const second = await ops.readSpending(callerWith(), 'player', {
    mode: 'scripted',
    cursor: page.next,
  });
  assert.ok(second.ok && second.value.status === 'page');
  assert.deepEqual(
    second.value.scopes.map((s) => s.scope.source),
    ['source-51', 'source-52', 'source-53', 'source-54', 'source-55'],
  );
  assert.equal(second.value.next, null);
  // After the last scope there is an empty page, not a missing account or a restart.
  const past = await ops.readSpending(callerWith(), 'player', {
    mode: 'scripted',
    cursor: { source: 'source-55', provider: null, item: null },
  });
  assert.ok(past.ok && past.value.status === 'page');
  assert.deepEqual([past.value.scopes, past.value.next], [[], null]);
  const none = await ops.readSpending(callerWith(), 'other', {
    mode: 'live',
    cursor: page.next,
  });
  assert.ok(none.ok && none.value.status === 'missingAccount');
});

test('a disclosure and a change attempt are each audited with their subject', async () => {
  const ops = operations();
  const caller = callerWith();
  const command = change({ mode: 'scripted' });
  assert.ok((await ops.setAllowance(caller, command)).ok);
  assert.ok((await ops.readUsage(caller, 'player')).ok);
  const { rows } = await testDb.admin.query<{
    action: string;
    outcome: string;
    subject_user_id: string | null;
    correlation_id: string;
  }>(
    `select action, outcome, subject_user_id, correlation_id
       from admin.access_audit order by observed_at desc limit 2`,
  );
  assert.deepEqual(
    rows.map((r) => [r.action, r.outcome, r.subject_user_id]),
    [
      ['account.usage.read', 'disclosure-authorized', 'player'],
      ['account.allowance.set', 'mutation-authorized', 'player'],
    ],
  );
  assert.equal(rows[1]?.correlation_id, command.commandId);
});

test('a grant expired by the database clock refuses reads and saves nothing', async () => {
  // The process clock says the grants are current; the database clock says not.
  const ops = operations({
    grants: allOn('player', '2001-01-01T00:00:00.000Z'),
    now: () => new Date('2000-01-01T00:00:00.000Z'),
  });
  const unchanged = await limitChanges();
  assert.deepEqual(await ops.readUsage(callerWith(), 'player'), {
    ok: false,
    code: 'not_available',
  });
  assert.deepEqual(
    await ops.setAllowance(callerWith(), change({ expectedVersion: '1' })),
    { ok: false, code: 'not_available' },
  );
  assert.deepEqual(await limitChanges(), unchanged);
});

test('AD-15 AD-28 after Usage wrote, a failed final check never says "not saved"', async () => {
  for (const [session, expected] of [
    ['changed', 'web_owner_changed'],
    ['unavailable', 'outcome_unknown'],
  ] as const) {
    const changes = (await limitChanges()).length;
    const read = await operations().readUsage(callerWith(), 'player');
    assert.ok(read.ok && read.value.status === 'account');
    const live = read.value.modes.live.limits.find(
      (l) => l.payer === 'account',
    );
    assert.ok(live);
    const result = await operations().setAllowance(
      callerWith(['current', session]),
      change({ expectedVersion: live.version, limitMicrousd: '6000000' }),
    );
    assert.deepEqual(result, { ok: false, code: expected });
    // The change was admitted and saved; only the receipt is withheld.
    assert.equal((await limitChanges()).length, changes + 1);
  }
});

test('the ordinary runtime login cannot write limits or delete Usage ledger rows', async () => {
  await testDb.admin.query('set role game_runtime');
  try {
    await assert.rejects(
      testDb.admin.query(
        `insert into usage_limit (id, mode, account_id, "window", amount_microusd, version)
         values (gen_random_uuid(), 'scripted', null, 'lifetime', 1, 1)`,
      ),
      /permission denied/,
    );
    await assert.rejects(
      testDb.admin.query('update usage_limit set amount_microusd = 0'),
      /permission denied/,
    );
    for (const table of [
      'usage_allocation',
      'usage_limit_window',
      'usage_meter',
      'usage_meter_day',
      'usage_operation_window',
    ]) {
      await assert.rejects(
        testDb.admin.query(`delete from ${table}`),
        /permission denied/,
        table,
      );
    }
    await assert.rejects(
      testDb.admin.query(
        `update usage_operation_window set starts_at = starts_at`,
      ),
      /permission denied/,
    );
    await assert.rejects(
      testDb.admin.query(
        `insert into usage_limit_change (change_id, limit_id, version, amount_microusd, operator_id, reason)
         values (gen_random_uuid(), gen_random_uuid(), 1, 1, 'x', 'x')`,
      ),
      /permission denied/,
    );
  } finally {
    await testDb.admin.query('reset role');
  }
});

test('AD-24 AD-32 the ordinary login is refused every read and change of the audit', async () => {
  await testDb.admin.query('set role game_runtime');
  try {
    for (const statement of [
      'select 1 from admin.access_audit',
      'update admin.access_audit set environment = environment',
      'delete from admin.access_audit',
      'truncate admin.access_audit',
    ]) {
      await assert.rejects(
        testDb.admin.query(statement),
        { code: '42501' },
        statement,
      );
    }
  } finally {
    await testDb.admin.query('reset role');
  }
});

test('the startup check finds nothing wrong with the runtime login but the database name', async () => {
  assert.deepEqual(await localSetup.checkRuntimeDatabaseRole(testDb.db), [
    'not connected as game_runtime to game',
  ]);
});

test('the startup check reports a runtime login that may delete from a new Usage table', async () => {
  await testDb.admin.query('grant delete on usage_meter to game_runtime');
  try {
    assert.ok(
      (await localSetup.checkRuntimeDatabaseRole(testDb.db)).includes(
        'public.usage_meter can be deleted from, emptied or given triggers',
      ),
    );
  } finally {
    await testDb.admin.query('revoke delete on usage_meter from game_runtime');
  }
});

const everyAccount = () => [
  grant('control.enter', null),
  grant('platform.freeze.set', null),
  grant('account.usage.read', null),
  grant('account.allowance.set', null),
];

test('a first allowance creates the account once, and a refused one creates nothing', async () => {
  await testDb.admin.query(
    `insert into "user" (id, name, email) values ('newcomer', 'New', 'new@example.test')`,
  );
  const ops = operations({ grants: everyAccount() });
  const caller = callerWith();
  const first = change({ targetUserId: 'newcomer', accountId: null });
  assert.deepEqual(await ops.setAllowance(caller, first), {
    ok: true,
    value: { status: 'applied', version: '1' },
  });
  assert.deepEqual(await ops.setAllowance(caller, first), {
    ok: true,
    value: { status: 'sameCommand', version: '1' },
  });
  assert.deepEqual(
    await ops.setAllowance(
      caller,
      change({ targetUserId: 'newcomer', accountId: null }),
    ),
    { ok: false, code: 'allowance_revision_mismatch' },
  );
  assert.deepEqual(
    await ops.setAllowance(
      caller,
      change({ accountId: null, expectedVersion: '1' }),
    ),
    { ok: false, code: 'invalid_request' },
  );
});

test('a first allowance under a command ID already spent elsewhere conflicts and leaves no account', async () => {
  await testDb.admin.query(
    `insert into "user" (id, name, email) values ('late', 'Late', 'late@example.test')`,
  );
  const {
    rows: [spent],
  } = await testDb.admin.query<{ id: string }>(
    `select c.change_id as id from usage_limit_change c
       join usage_limit l on l.id = c.limit_id where l.account_id = $1 limit 1`,
    [accountId],
  );
  assert.ok(spent);
  const ops = operations({ grants: everyAccount() });
  assert.deepEqual(
    await ops.setAllowance(
      callerWith(),
      change({ targetUserId: 'late', accountId: null, commandId: spent.id }),
    ),
    { ok: false, code: 'allowance_command_conflict' },
  );
  const accounts = await testDb.admin.query(
    `select id from usage_account where user_id = 'late'`,
  );
  assert.equal(accounts.rowCount, 0);
});

test('AD-27 freezing an account and the platform is recorded, replayed, refused when stale and audited', async () => {
  const ops = operations({ grants: everyAccount() });
  const caller = callerWith();
  const command = {
    targetUserId: 'player',
    commandId: randomUUID(),
    accountId,
    frozen: true,
    expectedVersion: null,
    reason: 'runaway',
  };
  const applied = { ok: true, value: { status: 'applied', version: '1' } };
  assert.deepEqual(await ops.setFreeze(caller, command), applied);
  assert.deepEqual(await ops.setFreeze(caller, command), {
    ok: true,
    value: { status: 'sameCommand', version: '1' },
  });
  assert.deepEqual(
    await ops.setFreeze(caller, { ...command, commandId: randomUUID() }),
    { ok: false, code: 'freeze_revision_mismatch' },
  );
  assert.deepEqual(await ops.setFreeze(caller, { ...command, frozen: false }), {
    ok: false,
    code: 'freeze_command_conflict',
  });
  const platform = {
    commandId: randomUUID(),
    frozen: true,
    expectedVersion: null,
    reason: 'stop all',
  };
  assert.deepEqual(await ops.setPlatformFreeze(caller, platform), applied);
  const state = await ops.readPlatformFreeze(caller);
  assert.ok(state.ok);
  assert.equal(state.value.freeze?.frozen, true);
  assert.equal(state.value.freeze.operatorId, 'staff');
  const read = await ops.readUsage(caller, 'player');
  assert.ok(read.ok && read.value.status === 'account');
  assert.equal(read.value.accountFreeze?.frozen, true);
  assert.equal(read.value.platformFreeze?.reason, 'stop all');
  const audit = await testDb.admin.query<{ coverage: string }>(
    `select coverage from admin.access_audit where action = 'platform.freeze.set'`,
  );
  assert.deepEqual(audit.rows, [{ coverage: 'platform' }]);
  assert.deepEqual(
    await operations().setPlatformFreeze(callerWith(), platform),
    { ok: false, code: 'not_available' },
  );
});

test('the staff login reads which spending is an estimate that may still change', async () => {
  const operationId = randomUUID();
  await testDb.admin.query(
    `insert into usage_operation (id, task_key, mode, account_id, cap_microusd, max_attempts, deadline, actor_id, purpose, opened_at, opened_day, attempt_count)
     values ($1, 'task/estimate', 'live', $2, 100, 1, now(), 'player', 'test', now(), current_date, 1)`,
    [operationId, accountId],
  );
  await testDb.admin.query(
    `insert into usage_allocation (operation_id, source, provider, item, cap_microusd, settled_microusd, reserved_microusd)
     values ($1, 's', 'p', 'i', 100, 40, 0)`,
    [operationId],
  );
  await testDb.admin.query(
    `insert into usage_attempt (id, operation_id, attempt_key, source, provider, item, amount_microusd, state, effect_id, cost_usd, cost_microusd, cost_basis, reconcile_after)
     values ($1, $2, 'call', 's', 'p', 'i', 100, 'settled', 'effect', 0.00004, 40, 'estimated', now())`,
    [randomUUID(), operationId],
  );
  const read = await operations().readUsage(callerWith(), 'player');
  assert.ok(read.ok && read.value.status === 'account');
  assert.equal(read.value.modes.live.provisionalMicrousd, '40');
  assert.equal(read.value.modes.scripted.provisionalMicrousd, '0');
});

test('the account list reads Usage only, needs the every-account grant and audits each row', async () => {
  const caller = callerWith();
  assert.deepEqual(await operations().listUsageAccounts(caller, {}), {
    ok: false,
    code: 'not_available',
  });
  const listed = await operations({
    grants: everyAccount(),
  }).listUsageAccounts(caller, {});
  assert.ok(listed.ok);
  assert.deepEqual(
    listed.value.accounts.map((account) => account.userId),
    ['newcomer', 'player'],
  );
  assert.equal(listed.value.accounts[1]?.frozen, true);
  assert.equal(
    listed.value.accounts[1].modes.live.allowanceMicrousd,
    '6000000',
  );
  assert.equal(listed.value.accounts[1].modes.live.provisionalMicrousd, '40');
  assert.equal(listed.value.next, null);
});

test('AD-15 AD-30 a change in flight at shutdown is saved and answers outcome_unknown', async () => {
  await testDb.admin.query(
    `insert into "user" (id, name, email) values ('straggler', 'Late', 'straggler@example.test')`,
  );
  const ops = operations({ grants: everyAccount() });
  const command = change({ targetUserId: 'straggler', accountId: null });
  const saved = async () =>
    (
      await testDb.admin.query(
        'select 1 from usage_limit_change where change_id = $1',
        [command.commandId],
      )
    ).rowCount;
  let drained = false;
  let write;
  let drain;
  // Holds the change at its insert, so that shutdown begins while it is in flight.
  await testDb.admin.query('begin');
  try {
    await testDb.admin.query('lock table usage_limit_change in share mode');
    // The session cannot be looked up again once shutdown has begun.
    write = ops.setAllowance(callerWith(['current', 'unavailable']), command);
    // Bounded, so that a change which never reaches the lock fails instead of hanging.
    for (let waiting = 0, tries = 0; waiting === 0; tries += 1) {
      assert.ok(tries < 300, 'the change never reached the held table');
      await new Promise((resolve) => setTimeout(resolve, 10));
      const locks = await testDb.admin.query(
        `select 1 from pg_locks
          where not granted and relation = 'usage_limit_change'::regclass`,
      );
      waiting = locks.rowCount ?? 0;
    }
    ops.stopAdmission();
    drain = ops.settled().then(() => {
      drained = true;
    });
    assert.deepEqual(await ops.me(callerWith()), {
      ok: false,
      code: 'unavailable',
    });
    assert.equal(drained, false);
  } finally {
    await testDb.admin.query('commit');
  }
  assert.deepEqual(await write, { ok: false, code: 'outcome_unknown' });
  await drain;
  assert.equal(await saved(), 1);
});
