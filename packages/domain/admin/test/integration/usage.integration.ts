// Admin's Usage read and allowance change against a real database and the real Usage
// ledger. Needs DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import type { Database } from '@offscreen/db';
import {
  createTestDatabase,
  type TestDatabase,
} from '@offscreen/db/test-database';
import { createAdministrationServices } from '@offscreen/usage/administration';
import { sql } from 'drizzle-orm';
import { AccessRepository } from '../../src/access/access.repository.js';
import type {
  AdminCaller,
  SessionCheck,
} from '../../src/access/admin-result.types.js';
import { createAdminServices } from '../../src/admin.module.js';
import { UsageClient } from '../../src/usage/usage.client.js';
import type { AdminAction, AdminGrant } from '../../src/schemas/index.js';
import { openAllowanceLogin, openAs } from '../fixtures/allowance-login.js';

const ENVIRONMENT = 'offscreen-0123456789abcdef';
const DESIGNATION = '3f0c6a52-8d1e-4b7a-9c53-1a2b3c4d5e6f';
const FAR = '2999-01-01T00:00:00.000Z';

const usage = createAdministrationServices();
let testDb: TestDatabase;
let allowance: Database;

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

/** Operations with these grants, over the runtime and allowance logins. */
function operations(
  grants: AdminGrant[],
  { now = () => new Date(), db = testDb.db, usageDb = allowance.db } = {},
) {
  return createAdminServices({
    db,
    usageDb,
    environment: ENVIRONMENT,
    grants,
    now,
  });
}

const callerWith = (sessions: SessionCheck[] = []): AdminCaller => ({
  actorId: 'staff',
  recheckSession: () => Promise.resolve(sessions.shift() ?? 'current'),
});

const change = (
  target: { targetUserId: string; accountId: string | null },
  extra: Record<string, unknown> = {},
) => ({
  ...target,
  commandId: randomUUID(),
  mode: 'live' as const,
  expectedVersion: null as string | null,
  limitMicrousd: '5000000',
  reason: 'local development',
  ...extra,
});

/** A user of the case's own, without a Usage account. */
async function newUser(database = testDb): Promise<string> {
  const userId = `user-${randomUUID()}`;
  await database.admin.query(
    `insert into "user" (id, name, email) values ($1, 'Player', $1 || '@example.test')`,
    [userId],
  );
  return userId;
}

/** A user of the case's own with an empty Usage account, as a command names them. */
async function newPlayer(database = testDb) {
  const targetUserId = await newUser(database);
  const opened = await usage.finance.financeTransaction(
    database.db,
    'nobody',
    (tx, fin) => usage.accounts.createAccount(tx, fin, targetUserId),
  );
  assert.ok(opened.kind === 'committed' && opened.value.kind === 'account');
  return { targetUserId, accountId: opened.value.accountId };
}

/** Every limit change of one account, oldest first. */
const limitChanges = async (accountId: string) =>
  (
    await testDb.admin.query<{ mode: string; amount: string; version: number }>(
      `select l.mode, c.amount_microusd::text as amount, c.version
         from usage_limit_change c join usage_limit l on l.id = c.limit_id
        where l.account_id = $1
        order by c.version, l.mode`,
      [accountId],
    )
  ).rows;

beforeAll(async () => {
  testDb = await createTestDatabase();
  allowance = await openAllowanceLogin(testDb);
  // A platform limit in live mode only, set by the provisioning login.
  const platform = await usage.finance.financeTransaction(
    testDb.owner,
    'nobody',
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
  assert.equal(platform.kind, 'committed');
});

afterAll(async () => {
  await allowance.close();
  await testDb.close();
});

test('AD-12 AD-13 AD-14 AD-45 AD-47 a change sets one mode lifetime limit, replays, and refuses stale or foreign input', async () => {
  const player = await newPlayer();
  const { accountId } = player;
  const ops = operations(allOn(player.targetUserId));
  const caller = callerWith();
  const first = change(player);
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
  assert.deepEqual(await ops.setAllowance(caller, change(player)), {
    ok: false,
    code: 'allowance_revision_mismatch',
  });
  // An account ID that is not the target user's account.
  assert.deepEqual(
    await ops.setAllowance(
      caller,
      change({ ...player, accountId: randomUUID() }),
    ),
    { ok: false, code: 'allowance_unavailable' },
  );
  assert.deepEqual(await limitChanges(accountId), [
    { mode: 'live', amount: '5000000', version: 1 },
  ]);

  // The figures: the live account limit, then the platform's; scripted untouched.
  const read = await ops.readUsage(caller, player.targetUserId);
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
    settledMicrousd: '0',
    remainingMicrousd: '5000000',
  });
});

test('AD-39 AD-40 spending comes one page at a time, resumed from the last scope', async () => {
  const { targetUserId, accountId } = await newPlayer();
  await testDb.admin.query(
    `insert into usage_meter (id, mode, account_id, source, provider, item, settled_microusd)
     select gen_random_uuid(), 'scripted', $1, 'source-' || lpad(n::text, 2, '0'), null, null, n
       from generate_series(1, 55) n`,
    [accountId],
  );
  const ops = operations(allOn(targetUserId));
  const first = await ops.readUsage(callerWith(), targetUserId);
  assert.ok(first.ok && first.value.status === 'account');
  const page = first.value.modes.scripted.spending;
  assert.equal(page.scopes.length, 50);
  assert.deepEqual(page.scopes[0], {
    scope: { source: 'source-01', provider: null, item: null },
    settledMicrousd: '1',
  });
  assert.deepEqual(page.next, {
    source: 'source-50',
    provider: null,
    item: null,
  });
  assert.equal(first.value.modes.live.spending.next, null);

  const second = await ops.readSpending(callerWith(), targetUserId, {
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
  const past = await ops.readSpending(callerWith(), targetUserId, {
    mode: 'scripted',
    cursor: { source: 'source-55', provider: null, item: null },
  });
  assert.ok(past.ok && past.value.status === 'page');
  assert.deepEqual([past.value.scopes, past.value.next], [[], null]);
  const without = await newUser();
  const none = await operations(allOn(without)).readSpending(
    callerWith(),
    without,
    {
      mode: 'live',
      cursor: page.next,
    },
  );
  assert.ok(none.ok && none.value.status === 'missingAccount');
});

test('AD-24 a disclosure and a change attempt are each audited with their subject', async () => {
  const player = await newPlayer();
  const { targetUserId } = player;
  const ops = operations(allOn(targetUserId));
  const caller = callerWith();
  const command = change(player, { mode: 'scripted' });
  assert.ok((await ops.setAllowance(caller, command)).ok);
  assert.ok((await ops.readUsage(caller, targetUserId)).ok);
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
      ['account.usage.read', 'disclosure-authorized', targetUserId],
      ['account.allowance.set', 'mutation-authorized', targetUserId],
    ],
  );
  assert.equal(rows[1]?.correlation_id, command.commandId);
});

test('AD-29 a grant expired by the database clock refuses reads and saves nothing', async () => {
  // The process clock says the grants are current; the database clock says not.
  const player = await newPlayer();
  const ops = operations(
    allOn(player.targetUserId, '2001-01-01T00:00:00.000Z'),
    { now: () => new Date('2000-01-01T00:00:00.000Z') },
  );
  assert.deepEqual(await ops.readUsage(callerWith(), player.targetUserId), {
    ok: false,
    code: 'not_available',
  });
  assert.deepEqual(await ops.setAllowance(callerWith(), change(player)), {
    ok: false,
    code: 'not_available',
  });
  assert.deepEqual(await limitChanges(player.accountId), []);
});

test('AD-29 a grant that expires while the change is open has expired for its last check', async () => {
  const records = new AccessRepository(testDb.db, allowance.db, ENVIRONMENT);
  await allowance.db.transaction(async (tx) => {
    // An instant after the transaction began and before the check: only a clock that keeps
    // running inside the transaction sees that it has passed.
    const { rows } = await tx.execute<{ passed: string }>(
      sql`select clock_timestamp()::text as passed`,
    );
    assert.ok(rows[0]);
    assert.equal(await records.areUnexpired([FAR], tx), true);
    assert.equal(await records.areUnexpired([FAR, rows[0].passed], tx), false);
  });
});

test('AD-28 after Usage wrote, a failed final check never says "not saved"', async () => {
  const player = await newPlayer();
  const { targetUserId, accountId } = player;
  const ops = operations(allOn(targetUserId));
  assert.ok((await ops.setAllowance(callerWith(), change(player))).ok);
  for (const [session, expected] of [
    ['changed', 'web_owner_changed'],
    ['unavailable', 'outcome_unknown'],
  ] as const) {
    const changes = (await limitChanges(accountId)).length;
    const read = await ops.readUsage(callerWith(), targetUserId);
    assert.ok(read.ok && read.value.status === 'account');
    const live = read.value.modes.live.limits.find(
      (l) => l.payer === 'account',
    );
    assert.ok(live);
    const result = await ops.setAllowance(
      callerWith(['current', session]),
      change(player, {
        expectedVersion: live.version,
        limitMicrousd: '6000000',
      }),
    );
    assert.deepEqual(result, { ok: false, code: expected });
    // The change was admitted and saved; only the receipt is withheld.
    assert.equal((await limitChanges(accountId)).length, changes + 1);
  }
});

test('AD-58 the ordinary login is refused every read and change of the audit', async () => {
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

const everyAccount = () => [
  grant('control.enter', null),
  grant('platform.freeze.set', null),
  grant('account.usage.read', null),
  grant('account.allowance.set', null),
];

test('AD-14 AD-44 a first allowance creates the account once, and a refused one creates nothing', async () => {
  const newcomer = { targetUserId: await newUser(), accountId: null };
  const player = await newPlayer();
  const ops = operations(everyAccount());
  const caller = callerWith();
  const first = change(newcomer);
  assert.deepEqual(await ops.setAllowance(caller, first), {
    ok: true,
    value: { status: 'applied', version: '1' },
  });
  assert.deepEqual(await ops.setAllowance(caller, first), {
    ok: true,
    value: { status: 'sameCommand', version: '1' },
  });
  assert.deepEqual(await ops.setAllowance(caller, change(newcomer)), {
    ok: false,
    code: 'allowance_revision_mismatch',
  });
  assert.deepEqual(
    await ops.setAllowance(
      caller,
      change({ ...player, accountId: null }, { expectedVersion: '1' }),
    ),
    { ok: false, code: 'invalid_request' },
  );
});

test('AD-44 AD-47 a first allowance under a command ID already spent elsewhere conflicts and leaves no account', async () => {
  const ops = operations(everyAccount());
  const spent = change(await newPlayer());
  assert.ok((await ops.setAllowance(callerWith(), spent)).ok);
  const late = await newUser();
  assert.deepEqual(
    await ops.setAllowance(
      callerWith(),
      change(
        { targetUserId: late, accountId: null },
        { commandId: spent.commandId },
      ),
    ),
    { ok: false, code: 'allowance_command_conflict' },
  );
  const accounts = await testDb.admin.query(
    `select id from usage_account where user_id = $1`,
    [late],
  );
  assert.equal(accounts.rowCount, 0);
});

test('AD-14 AD-16 AD-43 AD-45 AD-47 freezing an account and the platform is recorded, replayed, refused when stale and audited', async () => {
  const player = await newPlayer();
  const ops = operations(everyAccount());
  const caller = callerWith();
  const command = {
    ...player,
    commandId: randomUUID(),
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
  const read = await ops.readFreeze(caller, player.targetUserId);
  assert.ok(read.ok && read.value.status === 'account');
  assert.equal(read.value.accountFreeze?.frozen, true);
  assert.equal(read.value.platformFreeze?.reason, 'stop all');
  const audit = await testDb.admin.query<{ coverage: string }>(
    `select coverage from admin.access_audit where action = 'platform.freeze.set'`,
  );
  assert.deepEqual(audit.rows, [{ coverage: 'platform' }]);
  assert.deepEqual(
    await operations(allOn(player.targetUserId)).setPlatformFreeze(
      callerWith(),
      platform,
    ),
    { ok: false, code: 'not_available' },
  );
});

/** A settled call of one account whose cost is still an estimate: 40 microdollars. */
async function spendEstimate(
  { targetUserId, accountId }: { targetUserId: string; accountId: string },
  database = testDb,
): Promise<void> {
  const operationId = randomUUID();
  await database.admin.query(
    `insert into usage_operation (id, task_key, mode, account_id, cap_microusd, max_attempts, deadline, actor_id, purpose, opened_at, opened_day, attempt_count)
     values ($1::uuid, 'task/' || $1::text, 'live', $2, 100, 1, now(), $3, 'test', now(), current_date, 1)`,
    [operationId, accountId, targetUserId],
  );
  await database.admin.query(
    `insert into usage_allocation (operation_id, source, provider, item, cap_microusd, settled_microusd, reserved_microusd)
     values ($1, 's', 'p', 'i', 100, 40, 0)`,
    [operationId],
  );
  await database.admin.query(
    `insert into usage_attempt (id, operation_id, attempt_key, source, provider, item, amount_microusd, state, effect_id, cost_usd, cost_microusd, cost_basis, reconcile_after)
     values ($1::uuid, $2, 'call', 's', 'p', 'i', 100, 'settled', $1::text, 0.00004, 40, 'estimated', now())`,
    [randomUUID(), operationId],
  );
}

/** Every row that Usage keeps, by table. */
async function everythingInUsage(): Promise<Map<string, string[]>> {
  const rows = new Map<string, string[]>();
  const tables = await testDb.admin.query<{ name: string }>(
    `select table_name as name from information_schema.tables
      where table_schema = 'public' and table_name like 'usage\\_%' order by 1`,
  );
  for (const { name } of tables.rows) {
    const found = await testDb.admin.query<{ row: string }>(
      `select to_jsonb(t)::text as row from "${name}" t order by 1`,
    );
    rows.set(
      name,
      found.rows.map(({ row }) => row),
    );
  }
  return rows;
}

/** The tables in which a row was added, altered or removed, and how many. */
const differences = (
  before: Map<string, string[]>,
  after: Map<string, string[]>,
) =>
  [...before].flatMap(([table, rows]) => {
    const now = after.get(table) ?? [];
    const lost = rows.filter((row) => !now.includes(row));
    const added = now.filter((row) => !rows.includes(row));
    return lost.length + added.length === 0
      ? []
      : [{ table, lost: lost.length, added: added.length }];
  });

test('AD-27 an allowance change alters only its own limit, and a freeze no limit, cost or held money', async () => {
  const player = await newPlayer();
  const ops = operations(everyAccount());
  const caller = callerWith();
  await spendEstimate(player);
  // Money still held for a running call, beside the 40 microdollars that are settled.
  await testDb.admin.query(
    `update usage_allocation set reserved_microusd = 30
      where operation_id in (select id from usage_operation where account_id = $1)`,
    [player.accountId],
  );
  const freeze = {
    ...player,
    frozen: true,
    expectedVersion: null,
    reason: 'why',
  };
  assert.ok((await ops.setAllowance(caller, change(player))).ok);
  assert.ok(
    (await ops.setAllowance(caller, change(player, { mode: 'scripted' }))).ok,
  );
  const start = await everythingInUsage();
  assert.ok(
    (await ops.setFreeze(caller, { ...freeze, commandId: randomUUID() })).ok,
  );
  const frozen = await everythingInUsage();
  assert.deepEqual(differences(start, frozen), [
    { table: 'usage_freeze_change', lost: 0, added: 1 },
  ]);
  // Below what is already settled and held.
  assert.ok(
    (
      await ops.setAllowance(
        caller,
        change(player, { limitMicrousd: '10', expectedVersion: '1' }),
      )
    ).ok,
  );
  assert.deepEqual(differences(frozen, await everythingInUsage()), [
    { table: 'usage_limit', lost: 1, added: 1 },
    { table: 'usage_limit_change', lost: 0, added: 1 },
  ]);
  const limits = await testDb.admin.query(
    `select mode, amount_microusd::text as amount from usage_limit
      where account_id = $1 order by mode`,
    [player.accountId],
  );
  assert.deepEqual(limits.rows, [
    { mode: 'live', amount: '10' },
    { mode: 'scripted', amount: '5000000' },
  ]);
});

test('AD-11 the staff login reads which spending is an estimate that may still change', async () => {
  const player = await newPlayer();
  await spendEstimate(player);
  const read = await operations(allOn(player.targetUserId)).readUsage(
    callerWith(),
    player.targetUserId,
  );
  assert.ok(read.ok && read.value.status === 'account');
  assert.equal(read.value.modes.live.provisionalMicrousd, '40');
  assert.equal(read.value.modes.scripted.provisionalMicrousd, '0');
});

test('AD-17 the account list reads Usage only, needs the every-account grant and audits each row', async () => {
  // It lists every account there is, so it has a database of its own.
  const database = await createTestDatabase();
  const login = await openAllowanceLogin(database);
  try {
    const over = { db: database.db, usageDb: login.db };
    const caller = callerWith();
    const plain = await newPlayer(database);
    const player = await newPlayer(database);
    await newUser(database);
    const ops = operations(everyAccount(), over);
    assert.ok((await ops.setAllowance(caller, change(player))).ok);
    assert.ok(
      (
        await ops.setFreeze(caller, {
          ...player,
          commandId: randomUUID(),
          frozen: true,
          expectedVersion: null,
          reason: 'runaway',
        })
      ).ok,
    );
    await spendEstimate(player, database);
    assert.deepEqual(
      await operations(allOn(player.targetUserId), over).listUsageAccounts(
        caller,
        {},
      ),
      { ok: false, code: 'not_available' },
    );
    const listed = await ops.listUsageAccounts(caller, {});
    assert.ok(listed.ok);
    // The user without an account is not in it.
    const accounts = new Map(
      listed.value.accounts.map((account) => [account.userId, account]),
    );
    assert.deepEqual(
      [...accounts.keys()].sort(),
      [player.targetUserId, plain.targetUserId].sort(),
    );
    assert.equal(accounts.get(plain.targetUserId)?.frozen, false);
    const shown = accounts.get(player.targetUserId);
    assert.ok(shown);
    assert.equal(shown.frozen, true);
    assert.equal(shown.modes.live.allowanceMicrousd, '5000000');
    assert.equal(shown.modes.live.provisionalMicrousd, '40');
    // The one who spent today is first, with the amount the order is made from.
    assert.equal(listed.value.accounts[0]?.userId, player.targetUserId);
    assert.notEqual(shown.spentTodayMicrousd, '0');
    assert.equal(accounts.get(plain.targetUserId)?.spentTodayMicrousd, '0');
    assert.equal(listed.value.next, null);
    const audited = await database.admin.query<{ subject: string }>(
      `select subject_user_id as subject from admin.access_audit
        where outcome = 'disclosure-authorized' order by 1`,
    );
    assert.deepEqual(
      audited.rows.map((row) => row.subject),
      [player.targetUserId, plain.targetUserId].sort(),
    );
  } finally {
    await login.close();
    await database.close();
  }
});

test('AD-15 AD-54 a change in flight at shutdown is saved and answers outcome_unknown', async () => {
  const ops = operations(everyAccount());
  const command = change({ targetUserId: await newUser(), accountId: null });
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
    await testDb.waitUntilBlocked();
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

test('AD-65 a change’s transaction is cut at its own limit, under the connection’s longer one', async () => {
  // Admin's 5 s, injected shorter; the connection keeps the program's limit of 60 s.
  const client = new UsageClient(allowance.db, usage, 1000);

  const slow = await client.transact(async (tx) => {
    await tx.execute(sql`
      select pg_sleep(3)
    `);
    return 'ran past the limit';
  });
  const next = await client.transact(() => Promise.resolve('done'));

  assert.deepEqual(slow, {
    kind: 'refused',
    code: 'transaction_failed',
    failure: { kind: 'unanswered', sqlstate: '25P04' },
  });
  assert.deepEqual(next, { kind: 'committed', value: 'done' });
});

test('AD-30 AD-74 AD-75 with the two connections of the allowance login, pages opened at once are answered and a freeze waits for no figure', async () => {
  const player = await newPlayer();
  const { targetUserId } = player;
  const pool = openAs(testDb, 'game_admin_allowance', {
    DB_POOL_MAX: '2',
    DB_CONNECT_TIMEOUT_MS: '2000',
  });
  try {
    const ops = operations(
      [...allOn(targetUserId), grant('platform.freeze.set', null)],
      { usageDb: pool.db },
    );
    const caller = callerWith();
    const loads = await Promise.all(
      [1, 2, 3, 4, 5].flatMap(() => [
        ops.readUsage(caller, targetUserId),
        ops.readFreeze(caller, targetUserId),
        ops.readPlatformFreeze(caller),
      ]),
    );
    assert.deepEqual(
      loads.filter((one) => !one.ok),
      [],
    );

    // No figure can be read while this is held; no freeze needs the table.
    const figures = await testDb.owner.transaction(async (tx) => {
      await tx.execute(sql`lock table usage_meter in access exclusive mode`);
      const reading = [1, 2, 3].map(() => ops.readUsage(caller, targetUserId));
      await testDb.waitUntilBlocked();
      const read = await ops.readFreeze(caller, targetUserId);
      assert.equal(read.ok, true);
      const frozen = await ops.setFreeze(caller, {
        ...player,
        commandId: randomUUID(),
        frozen: true,
        expectedVersion: null,
        reason: 'local development',
      });
      assert.deepEqual(frozen, {
        ok: true,
        value: { status: 'applied', version: '1' },
      });
      // Wrapped, so that the transaction does not wait for the reads that wait for it.
      return { reading };
    });
    await Promise.all(figures.reading);
  } finally {
    await pool.close();
  }
});
