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
  migrationHistoryThrough,
  provision,
  withClient,
  type FixtureAdmin,
  type Profile,
} from '../fixtures/postgres.js';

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

async function devEnv(t: { after(fn: () => unknown): void }): Promise<{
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

test('migration 0014 backfill preserves historical lane rows and refuses invalid pairs', async (t) => {
  const p = await provision(admin, 'dev');
  t.after(() => p.cleanup());
  await p.migrate(migrationHistoryThrough(p, '0013_opposite_santa_claus'));
  const laneId = randomUUID();
  const routeApprovals = [
    {
      routeId: 'historic-route',
      routeVersion: 'v2',
      providerId: 'provider-h',
      modelId: 'model-h',
    },
  ];
  const changedAt = '2024-06-01T12:00:00.000Z';
  await withClient(p.urlOf(MIGRATOR), async (c) => {
    await c.query(
      `INSERT INTO usage_lane (
        id, issuer, billing_namespace, mode, revision, last_resume_revision,
        route_approvals, changed_at
      ) VALUES (
        $1::uuid, $2, $3, 'synthetic_only', 7, 5, $4::jsonb, $5::timestamptz
      )`,
      [
        laneId,
        'historic-issuer',
        'historic-namespace',
        JSON.stringify(routeApprovals),
        changedAt,
      ],
    );
  });
  const before = await withClient(p.urlOf(MIGRATOR), async (c) => {
    const r = await c.query(
      `SELECT issuer, billing_namespace, mode, revision::text, last_resume_revision::text,
              route_approvals, changed_at::text
       FROM usage_lane WHERE id = $1`,
      [laneId],
    );
    return r.rows[0] as Record<string, unknown>;
  });
  await p.migrate();
  const after = await withClient(p.urlOf(MIGRATOR), async (c) => {
    const r = await c.query(
      `SELECT issuer, billing_namespace, mode, revision::text, last_resume_revision::text,
              transport::text, route_approvals, changed_at::text
       FROM usage_lane WHERE id = $1`,
      [laneId],
    );
    return r.rows[0] as Record<string, unknown>;
  });
  assert.equal(after.transport, 'scripted');
  assert.equal(after.issuer, before.issuer);
  assert.equal(after.billing_namespace, before.billing_namespace);
  assert.equal(after.mode, before.mode);
  assert.equal(after.revision, before.revision);
  assert.equal(after.last_resume_revision, before.last_resume_revision);
  assert.deepEqual(after.route_approvals, before.route_approvals);
  assert.equal(after.changed_at, before.changed_at);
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
  const create = await executeAdminCommand(
    op,
    operatorAuthority,
    cmd({
      kind: 'create_lane',
      commandId: laneId,
      issuer: 'live-issuer',
      billingNamespace: 'live-ns',
      transport: 'live',
    }),
  );
  assert.equal(create.status, 'applied');
  const configure = await executeAdminCommand(
    op,
    operatorAuthority,
    cmd({
      kind: 'configure_lane',
      laneId,
      expectedRevision: '1',
      routeApprovals: [{ ...ROUTE, priceDigest: liveDigest }],
      disable: false,
    }),
  );
  assert.equal(configure.status, 'applied');
  assert.equal(
    (
      await executeAdminCommand(
        op,
        operatorAuthority,
        cmd({
          kind: 'resume_lane',
          laneId,
          expectedRevision: '2',
          transport: 'scripted',
        }),
      )
    ).status,
    'denied',
  );
  assert.equal(
    (
      await executeAdminCommand(
        op,
        operatorAuthority,
        cmd({
          kind: 'configure_lane',
          laneId,
          expectedRevision: '2',
          routeApprovals: [{ ...ROUTE }],
          disable: false,
        }),
      )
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
  await executeAdminCommand(
    op,
    operatorAuthority,
    cmd({
      kind: 'create_lane',
      commandId: laneId,
      issuer: 'live-issuer-2',
      billingNamespace: 'live-ns-2',
      transport: 'live',
    }),
  );
  await executeAdminCommand(
    op,
    operatorAuthority,
    cmd({
      kind: 'configure_lane',
      laneId,
      expectedRevision: '1',
      routeApprovals: [{ ...ROUTE, priceDigest: digestA }],
      disable: false,
    }),
  );
  await withClient(p.urlOf(FX_OPERATOR), async (c) => {
    await c.query(
      `UPDATE usage_lane SET mode = 'live_enabled', revision = 3, last_resume_revision = 3 WHERE id = $1`,
      [laneId],
    );
  });
  await executeAdminCommand(
    op,
    operatorAuthority,
    cmd({
      kind: 'configure_lane',
      laneId,
      expectedRevision: '3',
      routeApprovals: [{ ...ROUTE, priceDigest: digestB }],
      disable: false,
    }),
  );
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
    const r = await c.query(
      `SELECT transport::text FROM usage_lane WHERE id = $1`,
      [w.laneId],
    );
    return r.rows[0]?.transport;
  });
  assert.equal(transport, 'scripted');
  const auth = createAuthority();
  assert.equal(
    (await openOperation(ro, auth, admissionFor(w, 'task-1', '1000'))).status,
    'opened',
  );
});

test('live lane: only one competing insert wins under the finance lock', async (t) => {
  const { p, op } = await devEnv(t);
  const laneId = randomUUID();
  const accountId = randomUUID();
  const liveDigest = '2'.repeat(64);
  await executeAdminCommand(
    op,
    operatorAuthority,
    cmd({
      kind: 'create_lane',
      commandId: laneId,
      issuer: 'live-concurrency',
      billingNamespace: 'live-concurrency',
      transport: 'live',
    }),
  );
  await executeAdminCommand(
    op,
    operatorAuthority,
    cmd({
      kind: 'configure_lane',
      laneId,
      expectedRevision: '1',
      routeApprovals: [{ ...ROUTE, priceDigest: liveDigest }],
      disable: false,
    }),
  );
  await executeAdminCommand(
    op,
    operatorAuthority,
    cmd({
      kind: 'create_account',
      commandId: accountId,
      accountKey: `acct-${accountId}`,
      ownerUserId: 'user-concurrency',
      laneId,
    }),
  );
  const rt = p.open(FX_RUNTIME, 'fx-rt-live-conc', 4).db;
  const actorId = `actor-${accountId}`;
  const insertOpenOperation = (operationId: string) =>
    rt.transaction(async (tx) => {
      await lockFinance(tx);
      if (await laneHasOpenOperation(tx, laneId)) {
        return 'blocked' as const;
      }
      const digest = createHash('sha256').update(operationId).digest('hex');
      await tx.execute(sql`
        insert into usage_operation (
          id, task_namespace, task_id, account_id, lane_id, actor_id, beneficiary_user_id,
          purpose, story_id, capability, route_id, route_version, provider_id, model_id,
          price_digest, admission_digest, scope_revisions, execution_binding, cap_microusd,
          max_physical_dispatches, expires_at, created_at
        ) values (
          ${operationId}::uuid, 'concurrency', ${operationId}, ${accountId}::uuid,
          ${laneId}::uuid, ${actorId}, ${actorId}, 'p', null, 'c',
          ${ROUTE.routeId}, ${ROUTE.routeVersion}, ${ROUTE.providerId}, ${ROUTE.modelId},
          ${liveDigest}, ${digest}, '[]'::jsonb,
          '{"executionInvocationId":"00000000-0000-4000-8000-000000000099"}'::jsonb,
          1000, 1, (now() at time zone 'utc') + interval '1 hour',
          (now() at time zone 'utc')
        )`);
      return 'inserted' as const;
    });
  const results = await Promise.all([
    insertOpenOperation(randomUUID()),
    insertOpenOperation(randomUUID()),
  ]);
  assert.equal(results.filter((r) => r === 'inserted').length, 1);
  assert.equal(results.filter((r) => r === 'blocked').length, 1);
});
