// What the local Admin read and allowance write do while other database work is going on
// (ADM-D01 N03). Disposable owned PostgreSQL 17/18; serial, and the tests build on each
// other's state. The two timeout tests really wait for PostgreSQL's five-second transaction timeout.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  createAccountAdministration,
  type AccountUsage,
  type AdministrationGrant,
  type SetAccountAllowanceRequest,
} from '../../src/account-administration.js';
import { authorizeDispatch } from '../../src/dispatch.js';
import { openOperation, reserveAttempt } from '../../src/operations.js';
import { observeAttempt } from '../../src/settlement.js';
import {
  ALLOWANCE_ROLE,
  createAllowanceRole,
  type AllowanceRole,
} from '../fixtures/allowance-role.js';
import {
  admissionFor,
  attemptInputs,
  correlationOf,
  createAuthority,
  createAuthoritySchema,
  evidenceSource,
  observationFor,
  setupWorld,
  type AttemptInputs,
  type World,
} from '../fixtures/authority.js';
import {
  connectAdmin,
  FX_OPERATOR,
  FX_RUNTIME,
  provision,
  urlFor,
  waitFor,
  withClient,
  type FixtureAdmin,
  type Profile,
} from '../fixtures/postgres.js';

const ENVIRONMENT = 'offscreen-0123456789abcdef';
const ACTOR = 'staff-user';
const TARGET = 'user-1';
const TAKE_FINANCE_LOCK = 'SELECT pg_advisory_xact_lock(714092631::bigint)';

let admin: FixtureAdmin;
let p: Profile;
let role: AllowanceRole;
let allowance: Database;
let rt: Database['db'];
let w: World;
let attempt: { id: string; inputs: AttemptInputs };

const grants: AdministrationGrant[] = (
  ['control.enter', 'account.usage.read', 'account.allowance.set'] as const
).map((action) => ({
  designationId: randomUUID(),
  actorUserId: ACTOR,
  action,
  resourceUserId: action === 'control.enter' ? null : TARGET,
  environment: ENVIRONMENT,
  purpose: 'local-development-administration',
  expiresAt: new Date(Date.now() + 3_600_000).toISOString(),
}));

/** The same pool settings the API uses, unless a test overrides one. */
const openAllowance = (overrides: Record<string, string> = {}) =>
  createDatabase(
    readDatabaseConfig({
      DATABASE_URL: role.url,
      DB_POOL_MAX: '2',
      DB_STATEMENT_TIMEOUT_MS: '5000',
      DB_IDLE_TRANSACTION_TIMEOUT_MS: '5000',
      ...overrides,
    }),
    () => {},
  );

const failureCodes: string[] = [];
const administration = (db: Database['db'] = allowance.db) =>
  createAccountAdministration(
    db,
    { environment: ENVIRONMENT, grants },
    (_step, error) => {
      const failure = error as { code?: string; cause?: { code?: string } };
      failureCodes.push(failure.cause?.code ?? failure.code ?? 'unknown');
    },
  );

const read = (db?: Database['db']) =>
  administration(db).readAccountUsage({
    actorId: ACTOR,
    targetUserId: TARGET,
  });

async function readAccount(db?: Database['db']): Promise<AccountUsage> {
  const view = await read(db);
  assert.ok(view.status === 'account', JSON.stringify(view));
  // Every read has its own timestamp; the tests compare everything else.
  return { ...view, observedAt: '' };
}

/** `pause` runs once, inside the read, just before it first adds up money. */
function pausingBeforeTotals(
  database: Database,
  pause: () => Promise<void>,
): Database['db'] {
  const transaction: Database['db']['transaction'] = (work, config) =>
    database.db.transaction((tx) => {
      const execute = tx.execute.bind(tx);
      let paused = false;
      Object.assign(tx, {
        async execute(query: SQL) {
          const text = new PgDialect().sqlToQuery(query).sql;
          if (!paused && text.includes('usage_attempt')) {
            paused = true;
            await pause();
          }
          return execute(query);
        },
      });
      return work(tx);
    }, config);
  return { transaction } as Database['db'];
}

const asSuperuser = <T>(work: Parameters<typeof withClient<T>>[1]) =>
  withClient(urlFor(p.admin, 'postgres', p.admin.password, p.db), work);

const busyAllowanceConnections = () =>
  asSuperuser(
    async (c) =>
      (
        await c.query(
          `SELECT state FROM pg_stat_activity WHERE usename = $1 AND state <> 'idle'`,
          [ALLOWANCE_ROLE],
        )
      ).rowCount,
  );

const ledger = () =>
  asSuperuser(
    async (c) =>
      (
        await c.query(
          `SELECT (SELECT count(*)::int FROM usage_policy_revision) AS policies,
                  (SELECT count(*)::int FROM usage_admin_action) AS actions`,
        )
      ).rows[0],
  );

async function command(
  limitMicrousd: string,
): Promise<SetAccountAllowanceRequest> {
  const view = await readAccount();
  assert.ok(view.status === 'account');
  assert.ok(view.accountPolicy.status === 'effective');
  return {
    actorId: ACTOR,
    targetUserId: TARGET,
    accountId: w.accountId,
    commandId: randomUUID(),
    expectedRevision: view.accountPolicy.revision,
    limitMicrousd,
    reason: 'native fixture',
    auditId: randomUUID(),
    laneId: view.laneId,
  };
}

before(async () => {
  admin = await connectAdmin();
  p = await provision(admin, 'dev');
  await p.migrate();
  await createAuthoritySchema(p);
  await p.grantSynthetic();
  role = await createAllowanceRole(p);
  allowance = openAllowance();
  rt = p.open(FX_RUNTIME, 'fx-rt', 3).db;
  w = await setupWorld(p, p.open(FX_OPERATOR, 'fx-op', 3).db, {
    platformLifetime: '500000000',
    accountLifetime: '50000000',
  });

  // One sent, not yet settled attempt for the tests to settle.
  const authority = createAuthority();
  const admission = admissionFor(w, 'first', '500000');
  const opened = await openOperation(rt, authority, admission);
  assert.equal(opened.status, 'opened', JSON.stringify(opened));
  const operationId = (opened as { operationId: string }).operationId;
  const inputs = attemptInputs(admission, operationId, 1, '100000');
  const reserved = await reserveAttempt(
    rt,
    authority,
    operationId,
    inputs.binding,
    inputs.quote,
  );
  assert.equal(reserved.status, 'reserved', JSON.stringify(reserved));
  attempt = { id: (reserved as { attemptId: string }).attemptId, inputs };
  const authorized = await authorizeDispatch(
    rt,
    authority,
    attempt.id,
    inputs.binding,
    new AbortController().signal,
    new Date(Date.now() + 60_000).toISOString(),
  );
  assert.equal(authorized.status, 'authorized', JSON.stringify(authorized));
});

after(async () => {
  await allowance?.close();
  await p?.cleanup();
  await role?.drop(admin.client);
  await admin?.close();
});

test('N03 the read does not wait for the finance lock', async () => {
  await asSuperuser(async (holder) => {
    await holder.query('BEGIN');
    await holder.query(TAKE_FINANCE_LOCK);
    await readAccount();
    await holder.query('COMMIT');
  });
});

test('N03 a settlement and an allowance change committed mid-read are not in that read', async () => {
  const before = await readAccount();
  const request = await command('7000000');

  const during = await readAccount(
    pausingBeforeTotals(allowance, async () => {
      const settled = await observeAttempt(
        rt,
        evidenceSource,
        attempt.id,
        correlationOf(attempt.inputs.binding),
        observationFor(attempt.inputs.binding, {
          amount: '0.050000',
          effectId: 'effect-1',
        }),
      );
      assert.equal(settled.status, 'applied', JSON.stringify(settled));
      const changed = await administration().setAccountAllowance(request);
      assert.equal(changed.status, 'applied', JSON.stringify(changed));
    }),
  );
  assert.deepEqual(during, before);

  const next = await readAccount();
  assert.ok(next.status === 'account');
  assert.deepEqual(next.lifetimeUsage, {
    settledMicrousd: '50000',
    heldMicrousd: '450000',
  });
  assert.ok(next.allowance.status === 'effective');
  assert.equal(next.allowance.limitMicrousd, '7000000');
});

test('N03 two stuck reads are ended by the transaction timeout and free both connections', async () => {
  failureCodes.length = 0;
  await asSuperuser(async (holder) => {
    await holder.query('BEGIN');
    // The lane table is read late, so both reads get stuck holding a connection.
    await holder.query('LOCK TABLE usage_lane IN ACCESS EXCLUSIVE MODE');
    assert.deepEqual(await Promise.all([read(), read()]), [
      { status: 'unavailable' },
      { status: 'unavailable' },
    ]);
    // 25P04 is transaction_timeout, not a statement, lock or idle timeout.
    assert.deepEqual(failureCodes, ['25P04', '25P04']);
    assert.equal(await busyAllowanceConnections(), 0);
    await holder.query('COMMIT');
  });
  await Promise.all([readAccount(), readAccount()]);
});

test('N03 a read that times out between two statements is unavailable and the pool recovers', async () => {
  await allowance.close();
  // The idle timeout is raised so that only the transaction timeout can end this.
  allowance = openAllowance({ DB_IDLE_TRANSACTION_TIMEOUT_MS: '30000' });
  const result = await read(
    // Wait for the server to end the connection, not for a fixed time: PostgreSQL
    // times out by the wall clock, which can step backwards (it does under WSL2).
    pausingBeforeTotals(allowance, () =>
      waitFor(
        async () => (await busyAllowanceConnections()) === 0,
        'the server to end the idle read',
        20_000,
      ),
    ),
  );
  assert.deepEqual(result, { status: 'unavailable' });
  await Promise.all([readAccount(), readAccount()]);
});

test('N03 a write gives up on a busy finance lock, saves nothing and can be resent', async () => {
  const request = await command('8000000');
  const before = await ledger();
  await asSuperuser(async (holder) => {
    await holder.query('BEGIN');
    await holder.query(TAKE_FINANCE_LOCK);
    // The lock is released only after this answers, so the write timed out by itself.
    assert.deepEqual(await administration().setAccountAllowance(request), {
      status: 'denied',
      reason: 'transaction_failed',
    });
    await holder.query('COMMIT');
  });
  assert.deepEqual(await ledger(), before);
  const resent = await administration().setAccountAllowance(request);
  assert.equal(resent.status, 'applied', JSON.stringify(resent));
});
