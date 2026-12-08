// LIVE-LANE-01 lane transport and protected activation proofs (disposable PostgreSQL).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import type { Database } from '@offscreen/db';
import { executeAdminCommand } from '../../src/admin.js';
import { laneHasOpenOperation, lockFinance } from '../../src/db/queries.js';
import { openOperation } from '../../src/operations.js';
import {
  admissionFor,
  createAuthority,
  createAuthoritySchema,
  operatorAuthority,
  ROUTE,
  setupWorld,
  sha,
} from '../fixtures/authority.js';
import {
  connectAdmin,
  FX_OPERATOR,
  FX_RUNTIME,
  MIGRATOR,
  provision,
  withClient,
  type FixtureAdmin,
  type Profile,
} from '../fixtures/postgres.js';

const FINANCE_LOCK_KEY = 714092631;

let admin: FixtureAdmin;

before(async () => {
  admin = await connectAdmin();
});
after(async () => {
  await admin?.close();
});

const evidenceDigest = (): string => sha(`lane-transport:${randomUUID()}`);

const cmd = (body: Record<string, unknown>) => ({
  commandId: randomUUID(),
  operatorId: 'operator-1',
  reason: 'lane-transport-test',
  evidenceDigest: evidenceDigest(),
  ...body,
});

async function devEnv(t: {
  after(fn: () => unknown): void;
}): Promise<{
  p: Profile;
  op: Database['db'];
  ro: Database['db'];
}> {
  const p = await provision(admin, 'dev');
  t.after(() => p.cleanup());
  await p.migrate();
  await createAuthoritySchema(p);
  await p.grantSynthetic();
  return {
    p,
    op: p.open(FX_OPERATOR, 'fx-op', 3).db,
    ro: p.open(FX_RUNTIME, 'fx-rt', 3).db,
  };
}

test('migration backfill and invalid transport/mode refuse at the database', async (t) => {
  const { p } = await devEnv(t);
  await withClient(p.urlOf(MIGRATOR), async (c) => {
    await assert.rejects(
      c.query(
        `INSERT INTO usage_lane (id, issuer, billing_namespace, transport, mode, revision, last_resume_revision, route_approvals, changed_at)
         VALUES (gen_random_uuid(), 'i', 'n', 'live', 'synthetic_only', 1, 0, '[]'::jsonb, now())`,
      ),
      (e: { code?: string }) => e.code === '23514',
    );
  });
});

test('protected operator commands: transport immutability and live approvals', async (t) => {
  const { op } = await devEnv(t);
  const laneId = randomUUID();
  const liveDigest = 'd'.repeat(64);
  const create = await executeAdminCommand(op, operatorAuthority, cmd({
    kind: 'create_lane',
    commandId: laneId,
    issuer: 'live-issuer',
    billingNamespace: 'live-ns',
    transport: 'live',
  }));
  assert.equal(create.status, 'applied');
  const configure = await executeAdminCommand(op, operatorAuthority, cmd({
    kind: 'configure_lane',
    laneId,
    expectedRevision: '1',
    routeApprovals: [{ ...ROUTE, priceDigest: liveDigest }],
    disable: false,
  }));
  assert.equal(configure.status, 'applied');
  assert.equal(
    (
      await executeAdminCommand(op, operatorAuthority, cmd({
        kind: 'resume_lane',
        laneId,
        expectedRevision: '2',
        transport: 'scripted',
      }))
    ).status,
    'denied',
  );
  assert.equal(
    (
      await executeAdminCommand(op, operatorAuthority, cmd({
        kind: 'configure_lane',
        laneId,
        expectedRevision: '2',
        routeApprovals: [{ ...ROUTE }],
        disable: false,
      }))
    ).status,
    'denied',
    'scripted approval shape on live lane',
  );
});

test('runtime cannot mutate immutable lane transport', async (t) => {
  const { p } = await devEnv(t);
  await withClient(p.urlOf(FX_RUNTIME), async (c) => {
    await c.query('BEGIN');
    try {
      await assert.rejects(
        c.query(`UPDATE usage_lane SET transport = 'live' WHERE false`),
        (e: { code?: string }) => e.code === '42501',
      );
    } finally {
      await c.query('ROLLBACK');
    }
  });
  await withClient(p.urlOf(FX_OPERATOR), async (c) => {
    await c.query('BEGIN');
    try {
      await assert.rejects(
        c.query(`UPDATE usage_lane SET transport = 'live' WHERE false`),
        (e: { code?: string }) => e.code === '42501',
      );
    } finally {
      await c.query('ROLLBACK');
    }
  });
});

test('live configure route change disables an enabled live lane', async (t) => {
  const { p, op } = await devEnv(t);
  const laneId = randomUUID();
  const digestA = 'e'.repeat(64);
  const digestB = 'f'.repeat(64);
  await executeAdminCommand(op, operatorAuthority, cmd({
    kind: 'create_lane',
    commandId: laneId,
    issuer: 'live-issuer-2',
    billingNamespace: 'live-ns-2',
    transport: 'live',
  }));
  await executeAdminCommand(op, operatorAuthority, cmd({
    kind: 'configure_lane',
    laneId,
    expectedRevision: '1',
    routeApprovals: [{ ...ROUTE, priceDigest: digestA }],
    disable: false,
  }));
  await withClient(p.urlOf(FX_OPERATOR), async (c) => {
    await c.query(
      `UPDATE usage_lane SET mode = 'live_enabled', revision = 3, last_resume_revision = 3 WHERE id = $1`,
      [laneId],
    );
  });
  await executeAdminCommand(op, operatorAuthority, cmd({
    kind: 'configure_lane',
    laneId,
    expectedRevision: '3',
    routeApprovals: [{ ...ROUTE, priceDigest: digestB }],
    disable: false,
  }));
  const mode = await withClient(p.urlOf(FX_OPERATOR), async (c) => {
    const r = await c.query(`SELECT mode::text FROM usage_lane WHERE id = $1`, [
      laneId,
    ]);
    return r.rows[0]?.mode;
  });
  assert.equal(mode, 'disabled');
});

test('scripted fixture lane backfills to scripted transport', async (t) => {
  const { p, op, ro } = await devEnv(t);
  const w = await setupWorld(p, op, {
    platformLifetime: '1000000',
    accountLifetime: '500000',
  });
  const transport = await withClient(p.urlOf(FX_OPERATOR), async (c) => {
    const r = await c.query(`SELECT transport::text FROM usage_lane WHERE id = $1`, [
      w.laneId,
    ]);
    return r.rows[0]?.transport;
  });
  assert.equal(transport, 'scripted');
  const auth = createAuthority();
  assert.equal(
    (await openOperation(ro, auth, admissionFor(w, 'task-1', '1000'))).status,
    'opened',
  );
});

test('live single open-operation predicate under the finance lock', async (t) => {
  const { p, op } = await devEnv(t);
  const w = await setupWorld(p, op, {
    platformLifetime: '1000000',
    accountLifetime: '500000',
  });
  const rt = p.open(FX_RUNTIME, 'fx-rt-conc', 4).db;
  const operationId = randomUUID();
  const digest = createHash('sha256').update(operationId).digest('hex');
  const insert = await rt.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${FINANCE_LOCK_KEY}::bigint)`,
    );
    await lockFinance(tx);
    assert.equal(await laneHasOpenOperation(tx, w.laneId), false);
    await tx.execute(sql`
      insert into usage_operation (
        id, task_namespace, task_id, account_id, lane_id, actor_id, beneficiary_user_id,
        purpose, story_id, capability, route_id, route_version, provider_id, model_id,
        price_digest, admission_digest, scope_revisions, execution_binding, cap_microusd,
        max_physical_dispatches, expires_at, created_at
      ) values (
        ${operationId}::uuid, 'concurrency', 'one', ${w.accountId}::uuid,
        ${w.laneId}::uuid, ${w.actorId}, ${w.beneficiaryUserId}, 'p', null, 'c',
        'r', 'v', 'p', 'm', ${digest}, ${digest}, '[]'::jsonb,
        '{"executionInvocationId":"00000000-0000-4000-8000-000000000099"}'::jsonb,
        1000, 1, (now() at time zone 'utc') + interval '1 hour',
        (now() at time zone 'utc')
      )`);
    return 'inserted' as const;
  });
  assert.equal(insert, 'inserted');
  const blocked = await rt.transaction(async (tx) => {
    await tx.execute(
      sql`select pg_advisory_xact_lock(${FINANCE_LOCK_KEY}::bigint)`,
    );
    await lockFinance(tx);
    return (await laneHasOpenOperation(tx, w.laneId)) ? 'blocked' : 'opened';
  });
  assert.equal(blocked, 'blocked');
  void op;
});