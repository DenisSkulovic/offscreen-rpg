// Native composition qualification (G02). SOURCE ONLY: disposable PostgreSQL 18; serial.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { after, before, test, type TestContext } from 'node:test';
import { sql } from 'drizzle-orm';
import {
  createDatabase,
  readDatabaseConfig,
  type Database,
} from '@offscreen/db';
import { executeAdminCommand } from '../../src/admin.js';
import {
  openOperation as standaloneOpen,
  reserveAttempt as standaloneReserve,
} from '../../src/operations.js';
import { authorizeDispatch as standaloneAuthorize } from '../../src/dispatch.js';
import {
  claimPermit,
  type DispatchPermit,
  type PendingPermit,
} from '../../src/dispatch.js';
import {
  canonicalDigest,
  type Admission,
  type AttemptBinding,
  type Observation,
  type Quote,
  type ScopeRevision,
} from '../../src/schemas.js';
import {
  authorizeDispatch,
  bindRun,
  checkCombinedAffordability,
  closeOperation,
  financeTransaction,
  inspectOperation,
  lockActorAndPayer,
  observeAttempt,
  openOperation,
  publicationClearance,
  releaseReserved,
  reserveAttempt,
  type RunRef,
} from '../../src/composition/index.js';
import {
  assertActive,
  FinanceLock,
  type FinanceResult,
} from '../../src/composition/finance.js';
import * as tables from '../../src/db/tables.js';
import {
  attemptInputs,
  correlationOf,
  createAuthority,
  createAuthoritySchema,
  evidenceSource,
  FakeSender,
  LIFETIME,
  observationFor,
  operatorAuthority,
  admissionFor,
  readCounts,
  ROUTE,
  setupWorld,
  sha,
  type AttemptInputs,
  type Authority,
  type World,
} from '../fixtures/authority.js';
import { CommitFaultProxy } from '../fixtures/commit-proxy.js';
import {
  createCompositionRole,
  type CompositionRole,
} from '../fixtures/composition-role.js';
import {
  connectAdmin,
  FX_OPERATOR,
  FX_OWNER,
  FX_RUNTIME,
  MIGRATOR,
  RUNTIME,
  provision,
  waitBlocked,
  withClient,
  type FixtureAdmin,
  type Profile,
} from '../fixtures/postgres.js';

type D = Database['db'];
const FINANCE_LOCK_KEY = 714092631;
const RUN: RunRef = {
  namespace: 'dur-fixture',
  workflowId: 'workflow-1',
  runId: 'run-1',
};
const OTHER_RUN: RunRef = {
  namespace: 'dur-fixture',
  workflowId: 'workflow-1',
  runId: 'run-other',
};

let admin: FixtureAdmin;
const realFetch = globalThis.fetch;

before(async () => {
  globalThis.fetch = (() => {
    throw new Error('fetch is forbidden in the composition suite');
  }) as typeof fetch;
  admin = await connectAdmin();
});
after(async () => {
  globalThis.fetch = realFetch;
  await admin?.close();
});

function committed<T>(result: FinanceResult<T>): T {
  assert.equal(result.status, 'committed');
  return result.value;
}

const field = (r: object, key: string): string => {
  const v = (r as Record<string, unknown>)[key];
  assert.equal(typeof v, 'string', `missing ${key}`);
  return v as string;
};
const mig = (p: Profile) => p.urlOf(MIGRATOR);

async function rows<T = Record<string, unknown>>(
  p: Profile,
  text: string,
  values: unknown[] = [],
): Promise<T[]> {
  return withClient(
    mig(p),
    async (c) => (await c.query(text, values)).rows as T[],
  );
}

async function refresh(p: Profile, w: World): Promise<World> {
  const out: ScopeRevision[] = [];
  const scopes: Array<['platform' | 'account' | 'story', string]> = [
    ['platform', 'platform'],
    ['account', w.accountId],
    ...(w.storyId === null
      ? []
      : ([['story', w.storyId]] as Array<['story', string]>)),
  ];
  for (const [kind, key] of scopes) {
    const r = await rows<{ revision: string; digest: string }>(
      p,
      `SELECT revision::text, digest FROM usage_policy_revision WHERE scope_kind = $1 AND scope_key = $2 ORDER BY revision DESC LIMIT 1`,
      [kind, key],
    );
    if (r[0] !== undefined) {
      out.push({
        scopeKind: kind,
        scopeKey: key,
        revision: r[0].revision,
        digest: r[0].digest,
      });
    }
  }
  return { ...w, scopeRevisions: out };
}

const cmd = (c: Record<string, unknown>) => ({
  operatorId: 'operator-1',
  reason: 'fixture',
  evidenceDigest: sha(`cmd:${randomUUID()}`),
  commandId: randomUUID(),
  ...c,
});

async function attemptRow(p: Profile, id: string) {
  return (
    await rows<{
      state: string;
      actual_usd: string | null;
    }>(
      p,
      `SELECT state, actual_usd::text FROM usage_attempt WHERE id = $1`,
      [id],
    )
  )[0]!;
}

/**
 * The lane is single-flight: an attempt left `dispatch_committed` blocks the next open.
 * Close each such operation and observe a small final charge through the composed
 * evidence path (the same calls the clearance case proves), so every case starts from a
 * settled lane without touching a guard or an assertion.
 */
async function settleLane(p: Profile, db: D, op: D): Promise<number> {
  const open = await rows<{
    id: string;
    operation_id: string;
    physical_dispatch_key: string;
    logical_attempt_id: string;
    binding: { executionInvocationId: string };
    route_id: string;
    issuer: string;
    billing_namespace: string;
  }>(
    p,
    `SELECT a.id, o.id AS operation_id, a.physical_dispatch_key, a.logical_attempt_id,
            o.execution_binding AS binding, o.route_id, l.issuer, l.billing_namespace
       FROM usage_attempt a
       JOIN usage_operation o ON o.id = a.operation_id
       JOIN usage_lane l ON l.id = a.lane_id
      WHERE a.state IN ('dispatch_committed', 'uncertain')`,
  );
  for (const r of open) {
    const binding = {
      operationId: r.operation_id,
      physicalDispatchKey: r.physical_dispatch_key,
      logicalAttemptId: r.logical_attempt_id,
      execution: r.binding,
      routeId: r.route_id,
      issuer: r.issuer,
      billingNamespace: r.billing_namespace,
    } as unknown as AttemptBinding;
    const trust = {
      executionInvocationId: r.binding.executionInvocationId,
      expectedBindingDigest: canonicalDigest(r.binding),
    };
    await financeTransaction(db, (tx, fin) =>
      closeOperation(tx, fin, trust, r.operation_id, 'fixture settle'),
    );
    const done = await financeTransaction(db, (tx, fin) =>
      observeAttempt(
        tx,
        fin,
        evidenceSource,
        RUN,
        r.id,
        correlationOf(binding),
        observationFor(binding, {
          amount: '0.000010',
          effectId: `eff-settle-${r.id}`,
        }),
      ),
    );
    assert.equal(done.status, 'committed', JSON.stringify(done));
  }
  // A hold left by a deliberate conflict case: acknowledge it and resume the lane.
  const holds = await rows<{ id: string; attempt_id: string; lane_id: string }>(
    p,
    `SELECT b.id, b.attempt_id, a.lane_id
       FROM usage_observation b JOIN usage_attempt a ON a.id = b.attempt_id
      WHERE b.requires_hold AND NOT EXISTS (
        SELECT 1 FROM usage_admin_action x
         WHERE x.kind = 'acknowledge_incident' AND x.incident_id = b.id)`,
  );
  for (const h of holds) {
    const applied = await executeAdminCommand(
      op,
      operatorAuthority,
      cmd({
        kind: 'acknowledge_incident',
        laneId: h.lane_id,
        attemptId: h.attempt_id,
        incidentId: h.id,
        expectedRevision: await laneRevisionOf(p, h.lane_id),
      }),
    );
    assert.equal(applied.status, 'applied', JSON.stringify(applied));
  }
  const lanes = await rows<{ id: string; mode: string }>(
    p,
    `SELECT l.id, l.mode FROM usage_lane l
      WHERE l.mode <> 'disabled' AND (l.mode <> 'synthetic_only' OR EXISTS (
        SELECT 1 FROM usage_observation b JOIN usage_attempt a ON a.id = b.attempt_id
         WHERE a.lane_id = l.id AND b.requires_hold
           AND b.hold_lane_revision >= l.last_resume_revision))`,
  );
  for (const l of lanes) {
    const resumed = await executeAdminCommand(
      op,
      operatorAuthority,
      cmd({
        kind: 'resume_lane',
        laneId: l.id,
        expectedRevision: await laneRevisionOf(p, l.id),
      }),
    );
    assert.equal(resumed.status, 'applied', JSON.stringify(resumed));
  }
  return open.length;
}

async function laneRevisionOf(p: Profile, laneId: string): Promise<string> {
  return (
    await rows<{ revision: string }>(
      p,
      `SELECT revision::text FROM usage_lane WHERE id = $1`,
      [laneId],
    )
  )[0]!.revision;
}

/** JSON for failure messages: BigInt-safe. */
const show = (v: unknown): string =>
  JSON.stringify(v, (_k, x) => (typeof x === 'bigint' ? x.toString() : x));

async function usageCounts(p: Profile) {
  return readCounts(admin, p.db, mig(p));
}

async function composedOpen(
  db: D,
  auth: Authority,
  adm: Admission,
) {
  return financeTransaction(db, (tx, fin) =>
    openOperation(tx, fin, auth, adm),
  );
}

async function composedReserve(
  db: D,
  auth: Authority,
  opId: string,
  binding: AttemptBinding,
  quote: Quote,
  run: RunRef = RUN,
) {
  return financeTransaction(db, (tx, fin) =>
    reserveAttempt(tx, fin, auth, run, opId, binding, quote),
  );
}

async function composedAuthorize(
  db: D,
  auth: Authority,
  attemptId: string,
  inputs: AttemptInputs,
  run: RunRef = RUN,
) {
  return financeTransaction(db, (tx, fin) =>
    authorizeDispatch(
      tx,
      fin,
      auth,
      run,
      attemptId,
      inputs.binding,
      inputs.deadline,
    ),
  );
}

const trustedClose = (adm: Admission) => ({
  executionInvocationId: adm.executionInvocationId,
  expectedBindingDigest: canonicalDigest({
    executionInvocationId: adm.executionInvocationId,
  }),
});

async function laneRevision(
  p: Profile,
  laneId: string,
): Promise<{ revision: string; resume: string }> {
  const r = await rows<{ revision: string; resume: string }>(
    p,
    `SELECT revision::text, last_resume_revision::text AS resume FROM usage_lane WHERE id = $1`,
    [laneId],
  );
  return r[0]!;
}

async function prepBoundOp(
  env: { comp: D; auth: Authority },
  w: World,
  taskId: string,
  cap = '500000',
) {
  const adm = admissionFor(w, taskId, cap);
  const opened = await composedOpen(env.comp, env.auth, adm);
  assert.equal((opened as { value?: { status?: string } }).value?.status, 'opened', JSON.stringify(opened));
  const opId = field(committed(opened) as object, 'operationId');
  await financeTransaction(env.comp, (tx, fin) =>
    bindRun(tx, fin, opId, RUN),
  );
  return { adm, opId };
}

async function toDispatchCommitted(
  env: { comp: D; auth: Authority; sender: FakeSender },
  w: World,
  taskId: string,
) {
  const { adm, opId } = await prepBoundOp(env, w, taskId);
  const ri = attemptInputs(adm, opId, 1, '100000');
  const reserved = await composedReserve(
    env.comp,
    env.auth,
    opId,
    ri.binding,
    ri.quote,
  );
  const attemptId = field(committed(reserved) as object, 'attemptId');
  const authz = await composedAuthorize(env.comp, env.auth, attemptId, ri);
  const pending = (committed(authz) as { pending: PendingPermit }).pending;
  const signal = new AbortController().signal;
  const claim = claimPermit(pending, signal);
  assert.equal(claim.status, 'authorized');
  env.sender.send(
    (claim as { permit: DispatchPermit }).permit,
    ri.binding,
    signal,
    ri.wire,
  );
  return { adm, opId, ri, attemptId };
}

async function holdReasons(
  p: Profile,
  attemptId: string,
): Promise<string[]> {
  const r = await rows<{ reason: string }>(
    p,
    `SELECT m->>'value' AS reason FROM usage_observation o, jsonb_array_elements(o.evidence->'measurements') m WHERE o.attempt_id = $1 AND o.requires_hold AND m->>'name' = 'hold_reason' ORDER BY o.observed_at, o.id`,
    [attemptId],
  );
  return r.map((x) => x.reason);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) return 0;
  const idx = Math.ceil((p / 100) * sorted.length) - 1;
  return sorted[Math.max(0, idx)]!;
}

test('composition native (G02): handle, permit, run binding, clearance, role', async (t: TestContext) => {
  const upstream = {
    host: admin.host === 'localhost' ? '127.0.0.1' : admin.host,
    port: Number(admin.port),
  };
  // Each scenario owns one freshly provisioned database and its fixture roles, serially,
  // inside the one disposable server. The names below are rebound by `scenario`.
  let p!: Profile;
  let faults!: CommitFaultProxy;
  let compositionRole!: CompositionRole;
  let proxyRt!: ReturnType<typeof createDatabase>;
  let w!: World;
  const env = {
    p: undefined as unknown as Profile,
    comp: undefined as unknown as D,
    gameRt: undefined as unknown as D,
    standaloneRt: undefined as unknown as D,
    op: undefined as unknown as D,
    auth: undefined as unknown as Authority,
    authB: undefined as unknown as Authority,
    sender: undefined as unknown as FakeSender,
  };
  let halted: unknown;
  const DEFAULT_WORLD = {
    platformLifetime: '500000000',
    accountLifetime: '400000000',
  };

  // G02_ONLY=<regex> runs only the matching scenarios (each is independent).
  const only = process.env.G02_ONLY ? new RegExp(process.env.G02_ONLY) : undefined;
  const scenario = (
    name: string,
    body: () => Promise<void>,
    world: { platformLifetime: string; accountLifetime: string } = DEFAULT_WORLD,
  ) =>
    t.test(name, { skip: only !== undefined && !only.test(name) }, async () => {
      assert.equal(halted, undefined, `fixture cleanup failed earlier: ${String(halted)}`);
      const closers: Array<() => Promise<void>> = [];
      let role: CompositionRole | undefined;
      p = await provision(admin, 'dev');
      env.p = p;
      let failure: unknown;
      try {
        faults = await CommitFaultProxy.start(upstream);
        closers.push(() => faults.close());
        env.auth = createAuthority();
        env.authB = createAuthority();
        env.sender = new FakeSender();
        await p.migrate();
        await createAuthoritySchema(p);
        await p.grantSynthetic();
        role = await createCompositionRole(p);
        compositionRole = role;
        const comp = createDatabase(
          readDatabaseConfig({
            DATABASE_URL: `${role.url}?application_name=composition-rt`,
            DB_POOL_MAX: '8',
          }),
          () => {},
        );
        closers.push(() => comp.close());
        env.comp = comp.db;
        env.gameRt = p.open(RUNTIME, 'game-runtime', 2).db;
        env.standaloneRt = p.open(FX_RUNTIME, 'fx-standalone', 4).db;
        env.op = p.open(FX_OPERATOR, 'fx-op', 3).db;
        const u = new URL(`${role.url}?application_name=composition-proxy`);
        u.hostname = '127.0.0.1';
        u.port = String(faults.port);
        proxyRt = createDatabase(
          readDatabaseConfig({ DATABASE_URL: u.toString(), DB_POOL_MAX: '1' }),
          () => {},
        );
        closers.push(() => proxyRt.close());
        w = await setupWorld(p, env.op, world);
        await body();
      } catch (error) {
        failure = error;
      } finally {
        let cleanup: unknown;
        // A stuck pool must not block disposal: bound each close, record the failure, and let
        // the forced database drop below terminate whatever is left.
        for (const close of closers.reverse()) {
          await Promise.race([
            close(),
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error('pool close timed out')), 10_000).unref(),
            ),
          ]).catch((e) => (cleanup ??= e));
        }
        await p.cleanup().catch((e) => (cleanup ??= e));
        if (role) await role.drop(admin.client).catch((e) => (cleanup ??= e));
        if (cleanup !== undefined) halted = cleanup;
        if (failure === undefined && cleanup !== undefined) failure = cleanup;
      }
      if (failure !== undefined) throw failure;
    });

    await scenario('game_runtime refuses composed usage transactions (0001 unchanged)', async () => {
      const adm = admissionFor(w, 'gr-refuse', '500000');
      const open = await financeTransaction(env.gameRt, (tx, fin) =>
        openOperation(tx, fin, env.auth, adm),
      );
      assert.deepEqual(open, { status: 'denied', reason: 'transaction_failed' });
    });

    await scenario('Handle and boundary: forged or misuse refuses with no row changes', async () => {
      w = await refresh(p, w);
      const before = await usageCounts(p);
      const adm = admissionFor(w, 'hdl-1', '100000');
      let caught = '';
      try {
        await financeTransaction(env.comp, async (tx, fin) => {
          assertActive(fin, tx);
          // A second transaction on the same role: a nested finance transaction would
          // wait on the outer finance lock instead of reaching the handle check.
          await env.comp.transaction(async (tx2) => {
            assertActive(fin, tx2);
          });
          return 0;
        });
      } catch (e) {
        caught = (e as Error).message;
      }
      assert.equal(caught, 'FINANCE_HANDLE_REFUSED');
      try {
        await financeTransaction(env.comp, async (tx, fin) => {
          const bogus = Object.create(FinanceLock.prototype);
          assertActive(bogus, tx);
          return 0;
        });
      } catch (e) {
        caught = (e as Error).message;
      }
      assert.equal(caught, 'FINANCE_HANDLE_REFUSED');
      let kept: FinanceLock | undefined;
      const once = await financeTransaction(env.comp, async (_tx, fin) => {
        kept = fin;
        return 1;
      });
      assert.equal(once.status, 'committed');
      try {
        await financeTransaction(env.comp, async (tx) => {
          assertActive(kept, tx);
          return 0;
        });
      } catch (e) {
        caught = (e as Error).message;
      }
      assert.equal(caught, 'FINANCE_HANDLE_REFUSED');
      const after = await usageCounts(p);
      assert.deepEqual(after, before);
    });

    await scenario('Ambiguous commit after the server: commitUnknown, not_committed claim, readback', async () => {
      w = await refresh(p, w);
      const adm = admissionFor(w, 'amb-1', '500000');
      const opened = await composedOpen(env.comp, env.auth, adm);
      assert.equal(opened.status, "committed", JSON.stringify(opened));
      const opId = field(committed(opened) as object, 'operationId');
      await financeTransaction(env.comp, (tx, fin) =>
        bindRun(tx, fin, opId, RUN),
      );
      const ri = attemptInputs(adm, opId, 1, '100000');
      const reserved = await composedReserve(
        env.comp,
        env.auth,
        opId,
        ri.binding,
        ri.quote,
      );
      assert.equal(reserved.status, 'committed');
      const attemptId = field(committed(reserved) as object, 'attemptId');
      const signal = new AbortController().signal;
      const beforeSends = env.sender.count;

      faults.arm('after-server');
      let pending: PendingPermit | undefined;
      const lost = await financeTransaction(proxyRt.db, async (tx, fin) => {
        const result = await authorizeDispatch(
          tx,
          fin,
          env.auth,
          RUN,
          attemptId,
          ri.binding,
          ri.deadline,
        );
        if (result.status === 'dispatchCommitted') pending = result.pending;
        return result;
      });
      // The commit is acknowledged lost: the caller learns nothing, the permit stays unclaimable.
      assert.equal(lost.status, 'commitUnknown');
      assert.ok(pending, 'body produced a pending permit');
      assert.deepEqual(claimPermit(pending!, signal), {
        status: 'denied',
        reason: 'not_committed',
      });
      assert.equal(env.sender.count, beforeSends);
      assert.equal(faults.evidence.fired, 'after-server');
      const read1 = await financeTransaction(env.comp, async (tx, fin) => {
        const row = await tx
          .select({ state: tables.usageAttempt.state })
          .from(tables.usageAttempt)
          .where(sql`${tables.usageAttempt.id} = ${attemptId}`);
        return row[0]?.state;
      });
      assert.equal(read1.status, 'committed');
      assert.equal(read1.value, 'dispatch_committed');
      const again = await composedAuthorize(
        env.comp,
        env.auth,
        attemptId,
        ri,
      );
      assert.deepEqual(again, {
        status: 'committed',
        value: { status: 'denied', reason: 'not_reserved' },
      });

    });

    await scenario('Ambiguous commit before the server: commitUnknown and the attempt stays reserved', async () => {
      w = await refresh(p, w);
      const adm2 = admissionFor(w, 'amb-2', '500000');
      const o2 = await composedOpen(env.comp, env.auth, adm2);
      assert.equal(o2.status, 'committed', JSON.stringify(o2));
      assert.equal((o2 as any).value.status, 'opened', JSON.stringify(o2));
      const op2 = field(committed(o2) as object, 'operationId');
      await financeTransaction(env.comp, (tx, fin) =>
        bindRun(tx, fin, op2, RUN),
      );
      const ri2 = attemptInputs(adm2, op2, 1, '100000');
      const r2 = await composedReserve(
        env.comp,
        env.auth,
        op2,
        ri2.binding,
        ri2.quote,
      );
      const a2 = field(committed(r2) as object, 'attemptId');
      faults.arm('before-server');
      const lostBefore = await financeTransaction(proxyRt.db, async (tx, fin) =>
        authorizeDispatch(
          tx,
          fin,
          env.auth,
          RUN,
          a2,
          ri2.binding,
          ri2.deadline,
        ),
      );
      assert.equal(lostBefore.status, 'commitUnknown');
      assert.equal((await attemptRow(p, a2)).state, 'reserved');
        });

    await scenario('T2 permit: one dispatchCommitted and one claimable permit under race', async () => {
      w = await refresh(p, w);
      const adm = admissionFor(w, 't2-race', '500000');
      const op = await composedOpen(env.comp, env.auth, adm);
      const opId = field(committed(op) as object, 'operationId');
      await financeTransaction(env.comp, (tx, fin) =>
        bindRun(tx, fin, opId, RUN),
      );
      const ri = attemptInputs(adm, opId, 1, '100000');
      const res = await composedReserve(
        env.comp,
        env.auth,
        opId,
        ri.binding,
        ri.quote,
      );
      const attemptId = field(committed(res) as object, 'attemptId');
      const signal = new AbortController().signal;
      // A claim inside the body is refused; the body then rolls back, so the attempt stays reserved.
      let insideClaim: unknown;
      await assert.rejects(
        financeTransaction(env.comp, async (tx, fin) => {
          const a = await authorizeDispatch(
            tx,
            fin,
            env.auth,
            RUN,
            attemptId,
            ri.binding,
            ri.deadline,
          );
          assert.equal(a.status, 'dispatchCommitted');
          if (a.status === 'dispatchCommitted') {
            insideClaim = claimPermit(a.pending, signal);
          }
          throw new Error('roll back after the inside claim');
        }),
        /roll back after the inside claim/,
      );
      assert.deepEqual(insideClaim, {
        status: 'denied',
        reason: 'not_committed',
      });
      assert.equal((await attemptRow(p, attemptId)).state, 'reserved');
      const [x, y] = await Promise.all([
        composedAuthorize(env.comp, env.auth, attemptId, ri),
        composedAuthorize(env.comp, env.authB, attemptId, ri),
      ]);
      const wins = [x, y].filter(
        (r) =>
          r.status === 'committed' &&
          (r.value as { status: string }).status === 'dispatchCommitted',
      );
      assert.equal(wins.length, 1);
      const winner = wins[0]!;
      const pending = (committed(winner) as { pending: PendingPermit }).pending;
      const claimed = claimPermit(pending, signal);
      assert.equal(claimed.status, 'authorized');
      env.sender.send(
        (claimed as { permit: DispatchPermit }).permit,
        ri.binding,
        signal,
        ri.wire,
      );
      assert.deepEqual(claimPermit(pending, signal), {
        status: 'denied',
        reason: 'already_claimed',
      });
      assert.equal(env.sender.count, 1);
    });

    await scenario('Fresh dispatch authority: revoked, drift and disabled lane', async () => {
      w = await refresh(p, w);
      const mk = async (task: string) => {
        const adm = admissionFor(w, task, '500000');
        const op = await composedOpen(env.comp, env.auth, adm);
        assert.equal(
          (op as { value?: { status?: string } }).value?.status,
          'opened',
          JSON.stringify(op),
        );
        const opId = field(committed(op) as object, 'operationId');
        await financeTransaction(env.comp, (tx, fin) =>
          bindRun(tx, fin, opId, RUN),
        );
        const ri = attemptInputs(adm, opId, 1, '100000');
        const r = await composedReserve(
          env.comp,
          env.auth,
          opId,
          ri.binding,
          ri.quote,
        );
        return { adm, ri, attemptId: field(committed(r) as object, 'attemptId') };
      };
      const r1 = await mk('fresh-revoke');
      await withClient(p.urlOf(FX_OWNER), async (c) => {
        await c.query(
          `UPDATE usage_fx_authority.actor_root SET active = false WHERE actor_id = $1`,
          [w.actorId],
        );
      });
      const deniedAuth = await composedAuthorize(
        env.comp,
        env.auth,
        r1.attemptId,
        r1.ri,
      );
      assert.deepEqual(deniedAuth, {
        status: 'committed',
        value: { status: 'denied', reason: 'authority_refused' },
      });
      assert.equal((await attemptRow(p, r1.attemptId)).state, 'reserved');
      await withClient(p.urlOf(FX_OWNER), async (c) => {
        await c.query(
          `UPDATE usage_fx_authority.actor_root SET active = true WHERE actor_id = $1`,
          [w.actorId],
        );
      });

      const r2 = await mk('fresh-drift');
      await executeAdminCommand(
        env.op,
        operatorAuthority,
        cmd({
          kind: 'publish_policy',
          laneId: w.laneId,
          scopeKind: 'account',
          scopeKey: w.accountId,
          expectedRevision: '1',
          rules: [LIFETIME('a-life', '1')],
        }),
      );
      w = await refresh(p, w);
      const drift = await composedAuthorize(
        env.comp,
        env.auth,
        r2.attemptId,
        r2.ri,
      );
      const driftReason = (committed(drift) as { reason?: string }).reason;
      assert.ok(
        driftReason === 'authority_drift' ||
          driftReason === 'policy_drift' ||
          driftReason === 'rule_headroom',
        JSON.stringify(drift),
      );

      // Restore the account headroom the drift step lowered, so the lane case can reserve.
      await executeAdminCommand(
        env.op,
        operatorAuthority,
        cmd({
          kind: 'publish_policy',
          laneId: w.laneId,
          scopeKind: 'account',
          scopeKey: w.accountId,
          expectedRevision: '2',
          rules: [LIFETIME('a-life', '400000000')],
        }),
      );
      w = await refresh(p, w);
      const r3 = await mk('fresh-lane');
      const disabled = await executeAdminCommand(
        env.op,
        operatorAuthority,
        cmd({
          kind: 'configure_lane',
          laneId: w.laneId,
          expectedRevision: await laneRevisionOf(p, w.laneId),
          routeApprovals: [],
          disable: true,
        }),
      );
      assert.equal(disabled.status, 'applied', JSON.stringify(disabled));
      const laneDeny = await composedAuthorize(
        env.comp,
        env.auth,
        r3.attemptId,
        r3.ri,
      );
      assert.deepEqual(laneDeny, {
        status: 'committed',
        value: { status: 'denied', reason: 'lane_not_synthetic' },
      });
      // A disabled lane is never enabled by configure: restore the routes, then resume it.
      for (const command of [
        { kind: 'configure_lane', routeApprovals: [{ ...ROUTE }], disable: false },
        { kind: 'resume_lane' },
      ]) {
        const applied = await executeAdminCommand(
          env.op,
          operatorAuthority,
          cmd({
            ...command,
            laneId: w.laneId,
            expectedRevision: await laneRevisionOf(p, w.laneId),
          }),
        );
        assert.equal(applied.status, 'applied', JSON.stringify(applied));
      }
    });

    await scenario('Caller rollback in T2 leaves reserved; releaseReserved recovers', async () => {
      w = await refresh(p, w);
      const adm = admissionFor(w, 'roll-1', '500000');
      const op = await composedOpen(env.comp, env.auth, adm);
      const opId = field(committed(op) as object, 'operationId');
      await financeTransaction(env.comp, (tx, fin) =>
        bindRun(tx, fin, opId, RUN),
      );
      const ri = attemptInputs(adm, opId, 1, '100000');
      const res = await composedReserve(
        env.comp,
        env.auth,
        opId,
        ri.binding,
        ri.quote,
      );
      const attemptId = field(committed(res) as object, 'attemptId');
      const signal = new AbortController().signal;
      try {
        await financeTransaction(env.comp, async (tx, fin) => {
          const a = await authorizeDispatch(
            tx,
            fin,
            env.auth,
            RUN,
            attemptId,
            ri.binding,
            ri.deadline,
          );
          if (a.status === 'dispatchCommitted') {
            throw new Error('content-erased');
          }
          return a;
        });
        assert.fail('expected rollback throw');
      } catch (e) {
        assert.equal((e as Error).message, 'content-erased');
      }
      assert.equal((await attemptRow(p, attemptId)).state, 'reserved');
      const rel = await financeTransaction(env.comp, (tx, fin) =>
        releaseReserved(tx, fin, RUN, attemptId, 'erased'),
      );
      assert.equal((committed(rel) as { status: string }).status, 'released');
    });

    await scenario('Reserved-step recovery and run binding', async () => {
      w = await refresh(p, w);
      const adm = admissionFor(w, 'run-1', '500000');
      const op = await composedOpen(env.comp, env.auth, adm);
      const opId = field(committed(op) as object, 'operationId');
      const digestBefore = (
        await rows<{ d: string }>(
          p,
          `SELECT admission_digest AS d FROM usage_operation WHERE id = $1`,
          [opId],
        )
      )[0]!.d;
      const b1 = await financeTransaction(env.comp, (tx, fin) =>
        bindRun(tx, fin, opId, RUN),
      );
      assert.deepEqual(b1, { status: 'committed', value: { status: 'bound' } });
      const b2 = await financeTransaction(env.comp, (tx, fin) =>
        bindRun(tx, fin, opId, RUN),
      );
      assert.deepEqual(b2, { status: 'committed', value: { status: 'sameRun' } });
      const b3 = await financeTransaction(env.comp, (tx, fin) =>
        bindRun(tx, fin, opId, OTHER_RUN),
      );
      assert.deepEqual(b3, {
        status: 'committed',
        value: { status: 'denied', reason: 'run_conflict' },
      });
      const digestAfter = (
        await rows<{ d: string }>(
          p,
          `SELECT admission_digest AS d FROM usage_operation WHERE id = $1`,
          [opId],
        )
      )[0]!.d;
      assert.equal(digestBefore, digestAfter);

      const admUb = admissionFor(w, 'run-unbound', '500000');
      const opUb = await composedOpen(env.comp, env.auth, admUb);
      const opUbId = field(committed(opUb) as object, 'operationId');
      const riUb = attemptInputs(admUb, opUbId, 1, '100000');
      assert.deepEqual(
        await composedReserve(
          env.comp,
          env.auth,
          opUbId,
          riUb.binding,
          riUb.quote,
        ),
        {
          status: 'committed',
          value: { status: 'denied', reason: 'run_unbound' },
        },
      );

      const ri = attemptInputs(adm, opId, 1, '100000');
      const badReserve = await financeTransaction(env.comp, (tx, fin) =>
        reserveAttempt(
          tx,
          fin,
          env.auth,
          OTHER_RUN,
          opId,
          ri.binding,
          ri.quote,
        ),
      );
      assert.deepEqual(badReserve, {
        status: 'committed',
        value: { status: 'denied', reason: 'run_mismatch' },
      });
      const res = await composedReserve(
        env.comp,
        env.auth,
        opId,
        ri.binding,
        ri.quote,
      );
      const attemptId = field(committed(res) as object, 'attemptId');
      const rel = await financeTransaction(env.comp, (tx, fin) =>
        releaseReserved(tx, fin, RUN, attemptId, 'done'),
      );
      assert.equal((committed(rel) as { status: string }).status, 'released');
      const rel2 = await financeTransaction(env.comp, (tx, fin) =>
        releaseReserved(tx, fin, RUN, attemptId, 'again'),
      );
      assert.ok(
        (committed(rel2) as { status: string }).status === 'denied' ||
          (committed(rel2) as { status: string }).status === 'conflict',
      );
    });

    await scenario('Lock order: finance lock timeout refuses with no writes', async () => {
      w = await refresh(p, w);
      const before = await usageCounts(p);
      await withClient(mig(p), async (holder) => {
        await holder.query('BEGIN');
        await holder.query(
          `SELECT pg_advisory_xact_lock(${FINANCE_LOCK_KEY}::bigint)`,
        );
        const blocked = composedOpen(
          env.comp,
          env.auth,
          admissionFor(w, 'lock-wait', '100000'),
        );
        await waitBlocked(admin, 'composition-rt');
        const r = await blocked;
        assert.deepEqual(r, {
          status: 'denied',
          reason: 'transaction_failed',
        });
        await holder.query('ROLLBACK');
      });
      assert.deepEqual(await usageCounts(p), before);
    });

    await scenario('Clearance blocks and clears with inspectOperation agreement', async () => {
      w = await refresh(p, w);
      const adm = admissionFor(w, 'clr-1', '500000');
      const op = await composedOpen(env.comp, env.auth, adm);
      const opId = field(committed(op) as object, 'operationId');
      await financeTransaction(env.comp, (tx, fin) =>
        bindRun(tx, fin, opId, RUN),
      );
      const blockedOpen = await financeTransaction(env.comp, (tx, fin) =>
        publicationClearance(tx, fin, opId),
      );
      assert.deepEqual(blockedOpen, {
        status: 'committed',
        value: { status: 'blocked', reason: 'operation_open' },
      });
      const ri = attemptInputs(adm, opId, 1, '100000');
      const res = await composedReserve(
        env.comp,
        env.auth,
        opId,
        ri.binding,
        ri.quote,
      );
      const attemptId = field(committed(res) as object, 'attemptId');
      // A reserved attempt is released by closing; only a committed dispatch can take a final charge.
      const authorized = await composedAuthorize(env.comp, env.auth, attemptId, ri);
      assert.equal(
        (authorized as { value?: { status?: string } }).value?.status,
        'dispatchCommitted',
        JSON.stringify(authorized),
      );
      const trust = {
        executionInvocationId: adm.executionInvocationId,
        expectedBindingDigest: canonicalDigest({
          executionInvocationId: adm.executionInvocationId,
        }),
      };
      await financeTransaction(env.comp, (tx, fin) =>
        closeOperation(tx, fin, trust, opId, 'fixture close'),
      );
      const blockedFlight = await financeTransaction(env.comp, (tx, fin) =>
        publicationClearance(tx, fin, opId),
      );
      assert.deepEqual(blockedFlight, {
        status: 'committed',
        value: { status: 'blocked', reason: 'attempt_in_flight' },
      });
      await financeTransaction(env.comp, async (tx, fin) => {
        await observeAttempt(
          tx,
          fin,
          evidenceSource,
          RUN,
          attemptId,
          correlationOf(ri.binding),
          observationFor(ri.binding, {
            amount: '0.000010',
            effectId: 'eff-clr',
          }),
        );
        return null;
      });
      const cleared = await financeTransaction(env.comp, (tx, fin) =>
        publicationClearance(tx, fin, opId),
      );
      assert.deepEqual(cleared, {
        status: 'committed',
        value: { status: 'cleared' },
      });
      const inspect = await financeTransaction(env.comp, (tx, fin) =>
        inspectOperation(
          tx,
          fin,
          { by: 'id', operationId: opId },
          {
            actorId: w.actorId,
            accountId: w.accountId,
            purpose: 'fixture-purpose',
          },
        ),
      );
      assert.ok(inspect.status === 'committed' && inspect.value !== null);
    });

    await scenario('Sponsored lifetime allowance and combined affordability', async () => {
      w = await setupWorld(
        p,
        env.op,
        { platformLifetime: '10000000', accountLifetime: '5000000' },
        { laneId: w.laneId },
      );
      const published = await executeAdminCommand(
        env.op,
        operatorAuthority,
        cmd({
          kind: 'publish_policy',
          laneId: w.laneId,
          scopeKind: 'account',
          scopeKey: w.accountId,
          expectedRevision: '1',
          rules: [
            LIFETIME('a-life', '5000000'),
            LIFETIME('sponsored-lifetime', '2000000'),
          ],
        }),
      );
      assert.equal(published.status, 'applied', JSON.stringify(published));
      w = await refresh(p, w);
      const ok = await composedOpen(
        env.comp,
        env.auth,
        admissionFor(w, 'sp-ok', '1500000'),
      );
      assert.equal(ok.status, 'committed');
      const big = await composedOpen(
        env.comp,
        env.auth,
        admissionFor(w, 'sp-big', '2500000'),
      );
      assert.deepEqual(big, {
        status: 'committed',
        value: { status: 'denied', reason: 'rule_headroom' },
      });
      const facts = {
        accountId: w.accountId,
        storyId: w.storyId,
        capability: 'chat',
        routeId: ROUTE.routeId,
        providerId: ROUTE.providerId,
        modelId: ROUTE.modelId,
        purpose: 'fixture-purpose',
        scopeRevisions: w.scopeRevisions,
      };
      const combo = await financeTransaction(env.comp, (tx, fin) =>
        checkCombinedAffordability(tx, fin, facts, [600000n, 600000n]),
      );
      assert.deepEqual(combo, {
        status: 'committed',
        value: { status: 'denied', reason: 'rule_headroom' },
      });
      const payer = await financeTransaction(env.comp, (tx, fin) =>
        lockActorAndPayer(tx, fin, 'missing-actor'),
      );
      assert.deepEqual(payer, {
        status: 'committed',
        value: { status: 'denied', reason: 'account_unavailable' },
      });
    });

    await scenario(
      'Lock order: caller row lock vs standalone open, both orders',
      async () => {
        const composedBody = () => {
          const adm = admissionFor(w, `ord-c-${randomUUID().slice(0, 8)}`, '300000');
          return financeTransaction(env.comp, async (tx, fin) => {
            await lockActorAndPayer(tx, fin, w.actorId);
            return openOperation(tx, fin, env.auth, adm);
          });
        };
        const standaloneBody = () =>
          standaloneOpen(
            env.standaloneRt,
            env.auth,
            admissionFor(w, `ord-s-${randomUUID().slice(0, 8)}`, '300000'),
          );
        const withTimeout = async <T>(work: Promise<T>, label: string) => {
          const result = await Promise.race([
            work,
            new Promise<never>((_, reject) =>
              setTimeout(() => reject(new Error(`deadlock? ${label}`)), 12_000),
            ),
          ]);
          return result;
        };
        await withTimeout(
          Promise.all([composedBody(), standaloneBody()]),
          'composed-then-standalone parallel',
        );
        await withTimeout(
          Promise.all([standaloneBody(), composedBody()]),
          'standalone-then-composed parallel',
        );
      },
    );

    await scenario(
      'publicationClearance blocks: in-flight states, holds, pending',
      async () => {
        const block = async (opId: string, reason: string) => {
          const r = await financeTransaction(env.comp, (tx, fin) =>
            publicationClearance(tx, fin, opId),
          );
          assert.deepEqual(r, {
            status: 'committed',
            value: { status: 'blocked', reason },
          });
        };
        const { adm: admR, opId: opR } = await prepBoundOp(env, w, 'clr-res');
        const riR = attemptInputs(admR, opR, 1, '100000');
        await composedReserve(env.comp, env.auth, opR, riR.binding, riR.quote);
        // Closing an operation releases its reserved attempt, so a reserved attempt is only ever
        // seen under an open operation: that reason comes first.
        await block(opR, 'operation_open');
        const closeFor = (adm: { executionInvocationId: string }, opId: string) =>
          financeTransaction(env.comp, (tx, fin) =>
            closeOperation(
              tx,
              fin,
              {
                executionInvocationId: adm.executionInvocationId,
                expectedBindingDigest: canonicalDigest({
                  executionInvocationId: adm.executionInvocationId,
                }),
              },
              opId,
              'fixture close',
            ),
          );

        const { adm: admD, opId: opD, ri: riD, attemptId: attD } =
          await toDispatchCommitted(env, w, 'clr-dc');
        await block(opD, 'operation_open');
        await closeFor(admD, opD);
        await block(opD, 'attempt_in_flight');

        await financeTransaction(env.comp, (tx, fin) =>
          observeAttempt(
            tx,
            fin,
            evidenceSource,
            RUN,
            attD,
            correlationOf(riD.binding),
            observationFor(riD.binding, { amount: '-1', effectId: 'eff-bad' }),
          ),
        );
        assert.equal((await attemptRow(p, attD)).state, 'uncertain');
        await block(opD, 'attempt_in_flight');

        const { adm: admH, opId: opH, ri: riH, attemptId: attH } =
          await toDispatchCommitted(env, w, 'clr-hold');
        await financeTransaction(env.comp, (tx, fin) =>
          observeAttempt(
            tx,
            fin,
            evidenceSource,
            RUN,
            attH,
            correlationOf(riH.binding),
            observationFor(riH.binding, {
              amount: '0.5',
              effectId: `eff-${riH.binding.physicalDispatchKey}`,
            }),
          ),
        );
        await closeFor(admH, opH);
        await block(opH, 'open_incident');

        const lane = await laneRevision(p, w.laneId);
        const unacked = await rows<{ id: string }>(
          p,
          `SELECT o.id FROM usage_observation o WHERE o.attempt_id = $1 AND o.requires_hold LIMIT 1`,
          [attH],
        );
        await executeAdminCommand(
          env.op,
          operatorAuthority,
          cmd({
            kind: 'acknowledge_incident',
            laneId: w.laneId,
            attemptId: attH,
            incidentId: unacked[0]!.id,
            expectedRevision: lane.revision,
          }),
        );
        await block(opH, 'open_incident');

        await executeAdminCommand(
          env.op,
          operatorAuthority,
          cmd({
            kind: 'resume_lane',
            laneId: w.laneId,
            expectedRevision: lane.revision,
          }),
        );

        const { adm: admP, opId: opP, ri: riP, attemptId: attP } = await toDispatchCommitted(
          env,
          w,
          'clr-pend',
        );
        const insp = await financeTransaction(env.comp, (tx, fin) =>
          inspectOperation(tx, fin, { by: 'id', operationId: opP }, {
            actorId: w.actorId,
            accountId: w.accountId,
            purpose: 'fixture-purpose',
          }),
        );
        assert.ok(
          insp.status === 'committed' &&
            insp.value !== null &&
            BigInt(insp.value.totals.pendingMicrousd) > 0n,
        );
        // Pending money exists only while an attempt is in flight, so `pending_nonzero` is not
        // reachable natively past `attempt_in_flight`; the unit table over clearance facts owns it.
        await block(opP, 'operation_open');
        await closeFor(admP, opP);
        await block(opP, 'attempt_in_flight');
        void admH;
        void riP;
        void attP;
        void admD;
      },
    );

    await scenario('Sponsored lowering and held-unknown allowance', async () => {
      w = await setupWorld(
        p,
        env.op,
        { platformLifetime: '20000000', accountLifetime: '15000000' },
        { laneId: w.laneId },
      );
      const published1 = await executeAdminCommand(
        env.op,
        operatorAuthority,
        cmd({
          kind: 'publish_policy',
          laneId: w.laneId,
          scopeKind: 'account',
          scopeKey: w.accountId,
          expectedRevision: '1',
          rules: [
            LIFETIME('a-life', '15000000'),
            LIFETIME('sponsored-lifetime', '3000000'),
          ],
        }),
      );
      assert.equal(published1.status, 'applied', JSON.stringify(published1));
      w = await refresh(p, w);
      const settled = await toDispatchCommitted(env, w, 'sp-settle');
      const settledUsd = (
        await rows<{ a: string }>(
          p,
          `SELECT actual_usd::text AS a FROM usage_attempt WHERE id = $1`,
          [settled.attemptId],
        )
      )[0]?.a;
      await financeTransaction(env.comp, (tx, fin) =>
        observeAttempt(
          tx,
          fin,
          evidenceSource,
          RUN,
          settled.attemptId,
          correlationOf(settled.ri.binding),
          observationFor(settled.ri.binding, {
            amount: '0.001000',
            effectId: 'eff-sp-settle',
          }),
        ),
      );
      const afterSettle = (
        await rows<{ a: string }>(
          p,
          `SELECT actual_usd::text AS a FROM usage_attempt WHERE id = $1`,
          [settled.attemptId],
        )
      )[0]!.a;
      const published2 = await executeAdminCommand(
        env.op,
        operatorAuthority,
        cmd({
          kind: 'publish_policy',
          laneId: w.laneId,
          scopeKind: 'account',
          scopeKey: w.accountId,
          expectedRevision: '2',
          rules: [
            LIFETIME('a-life', '15000000'),
            LIFETIME('sponsored-lifetime', '100500'),
          ],
        }),
      );
      assert.equal(published2.status, 'applied', JSON.stringify(published2));
      w = await refresh(p, w);
      const refused = await prepBoundOp(env, w, 'sp-after-lower');
      const riN = attemptInputs(refused.adm, refused.opId, 1, '100000');
      assert.deepEqual(
        await composedReserve(
          env.comp,
          env.auth,
          refused.opId,
          riN.binding,
          riN.quote,
        ),
        {
          status: 'committed',
          value: { status: 'denied', reason: 'rule_headroom' },
        },
      );
      assert.equal(
        (
          await rows<{ a: string }>(
            p,
            `SELECT actual_usd::text AS a FROM usage_attempt WHERE id = $1`,
            [settled.attemptId],
          )
        )[0]!.a,
        afterSettle,
      );
      void settledUsd;

      const held = await prepBoundOp(env, w, 'sp-held');
      const riH = attemptInputs(held.adm, held.opId, 1, '800000');
      const resH = await composedReserve(
        env.comp,
        env.auth,
        held.opId,
        riH.binding,
        riH.quote,
      );
      const attH = field(committed(resH) as object, 'attemptId');
      await financeTransaction(env.comp, (tx, fin) =>
        observeAttempt(
          tx,
          fin,
          evidenceSource,
          RUN,
          attH,
          correlationOf(riH.binding),
          observationFor(riH.binding, { amount: 'NaN', effectId: null }),
        ),
      );
      assert.equal((await attemptRow(p, attH)).state, 'uncertain');
      assert.deepEqual(
        await composedOpen(env.comp, env.auth, admissionFor(w, 'sp-held-block', '1000000')),
        {
          status: 'committed',
          value: { status: 'denied', reason: 'rule_headroom' },
        },
      );
    });

    await scenario(
      'lockActorAndPayer serializes concurrent bodies on the actor advisory key',
      async () => {
        let firstInside: (() => void) | undefined;
        const firstEntered = new Promise<void>((r) => (firstInside = r));
        let releaseFirst: (() => void) | undefined;
        const firstGate = new Promise<void>((r) => (releaseFirst = r));
        const order: string[] = [];
        const one = financeTransaction(env.comp, async (tx, fin) => {
          // The payer is found by owner user id: lock under the account owner, not the actor id.
          const r = await lockActorAndPayer(tx, fin, w.beneficiaryUserId);
          assert.equal(r.status, 'locked');
          order.push('a-start');
          firstInside?.();
          await firstGate;
          order.push('a-end');
          return r;
        });
        // A second finance transaction cannot sit on the actor key: it would
        // first take the same exclusive finance lock and deadlock. An authority
        // writer takes only the actor key, which is the serialization this proves.
        const waiter = new URL(compositionRole!.url);
        waiter.searchParams.set('application_name', 'actor-waiter');
        const two = (async () => {
          await firstEntered;
          await withClient(waiter.toString(), async (c) => {
            await c.query('BEGIN');
            order.push('b-wait');
            await c.query(
              'SELECT pg_advisory_xact_lock(hashtextextended($1, 0))',
              [`actor:${w.beneficiaryUserId}`],
            );
            order.push('b');
            await c.query('COMMIT');
          });
        })();
        try {
          await firstEntered;
          await waitBlocked(admin, 'actor-waiter');
        } finally {
          releaseFirst?.();
        }
        await Promise.all([one, two]);
        assert.deepEqual(order, ['a-start', 'b-wait', 'a-end', 'b']);
      },
    );

    const refusedRelease = async (attemptId: string, run: RunRef, reason: string) => {
      const before = await attemptRow(p, attemptId);
      assert.deepEqual(
        await financeTransaction(env.comp, (tx, fin) =>
          releaseReserved(tx, fin, run, attemptId, 'refused'),
        ),
        { status: 'committed', value: { status: 'denied', reason } },
      );
      assert.deepEqual(await attemptRow(p, attemptId), before);
    };

    await scenario('releaseReserved refused from dispatch_committed', async () => {
      const dc = await toDispatchCommitted(env, w, 'rel-dc');
      assert.equal((await attemptRow(p, dc.attemptId)).state, 'dispatch_committed');
      await refusedRelease(dc.attemptId, RUN, 'not_reserved');
    });

    await scenario('releaseReserved refused from uncertain', async () => {
      // A real dispatch, then valid non-final uncertain evidence for that physical attempt.
      const dc = await toDispatchCommitted(env, w, 'rel-unc');
      const observed = await financeTransaction(env.comp, (tx, fin) =>
        observeAttempt(
          tx,
          fin,
          evidenceSource,
          RUN,
          dc.attemptId,
          correlationOf(dc.ri.binding),
          observationFor(dc.ri.binding, {
            kind: 'uncertain',
            amount: null,
            effectId: null,
            final: false,
          }),
        ),
      );
      assert.equal(observed.status, 'committed', JSON.stringify(observed));
      assert.equal((await attemptRow(p, dc.attemptId)).state, 'uncertain');
      await refusedRelease(dc.attemptId, RUN, 'not_reserved');
    });

    await scenario('releaseReserved refused for a foreign Run from reserved', async () => {
      const { adm, opId } = await prepBoundOp(env, w, 'rel-run');
      const ri = attemptInputs(adm, opId, 1, '100000');
      const reserved = await composedReserve(
        env.comp,
        env.auth,
        opId,
        ri.binding,
        ri.quote,
      );
      assert.equal(
        (reserved as { value?: { status?: string } }).value?.status,
        'reserved',
        JSON.stringify(reserved),
      );
      const attemptId = field(committed(reserved) as object, 'attemptId');
      await refusedRelease(attemptId, OTHER_RUN, 'run_mismatch');
      assert.equal((await attemptRow(p, attemptId)).state, 'reserved');
    });

    await scenario(
      'lockActorAndPayer refuses zero, duplicate, and disabled payer accounts',
      async () => {
        const denied = { status: 'denied', reason: 'account_unavailable' } as const;
        assert.deepEqual(
          await financeTransaction(env.comp, (tx, fin) =>
            lockActorAndPayer(tx, fin, 'actor-with-no-usage-account'),
          ),
          { status: 'committed', value: denied },
        );
        const owner = (
          await rows<{ o: string }>(
            p,
            `SELECT owner_user_id AS o FROM usage_account WHERE id = $1`,
            [w.accountId],
          )
        )[0]!.o;
        const dupId = randomUUID();
        await withClient(mig(p), async (c) => {
          await c.query(
            `INSERT INTO usage_account (id, account_key, owner_user_id, enabled, revision, created_at)
             VALUES ($1, $2, $3, true, 1, now())`,
            [dupId, `dup-${dupId.slice(0, 8)}`, owner],
          );
        });
        try {
          assert.deepEqual(
            await financeTransaction(env.comp, (tx, fin) =>
              lockActorAndPayer(tx, fin, owner),
            ),
            { status: 'committed', value: denied },
          );
        } finally {
          await withClient(mig(p), async (c) => {
            await c.query(`DELETE FROM usage_account WHERE id = $1`, [dupId]);
          });
        }
        const accountRevision = async () =>
          (
            await rows<{ r: string }>(
              p,
              `SELECT revision::text AS r FROM usage_account WHERE id = $1`,
              [w.accountId],
            )
          )[0]!.r;
        const disabled = await executeAdminCommand(
          env.op,
          operatorAuthority,
          cmd({
            kind: 'control_account',
            accountId: w.accountId,
            laneId: w.laneId,
            expectedRevision: await accountRevision(),
            enabled: false,
          }),
        );
        assert.equal(disabled.status, 'applied', JSON.stringify(disabled));
        assert.deepEqual(
          await financeTransaction(env.comp, (tx, fin) =>
            lockActorAndPayer(tx, fin, owner),
          ),
          { status: 'committed', value: denied },
        );
      },
    );

    await scenario('T2 claim refused after transaction rollback', async () => {
      const { adm, opId } = await prepBoundOp(env, w, 'claim-rb');
      const ri = attemptInputs(adm, opId, 1, '100000');
      const attemptId = field(
        committed(
          await composedReserve(
            env.comp,
            env.auth,
            opId,
            ri.binding,
            ri.quote,
          ),
        ) as object,
        'attemptId',
      );
      const signal = new AbortController().signal;
      let pending: PendingPermit | undefined;
      try {
        await financeTransaction(env.comp, async (tx, fin) => {
          const a = await authorizeDispatch(
            tx,
            fin,
            env.auth,
            RUN,
            attemptId,
            ri.binding,
            ri.deadline,
          );
          if (a.status === 'dispatchCommitted') pending = a.pending;
          throw new Error('caller-rollback');
        });
        assert.fail('expected rollback');
      } catch (e) {
        assert.equal((e as Error).message, 'caller-rollback');
      }
      assert.equal((await attemptRow(p, attemptId)).state, 'reserved');
      assert.deepEqual(claimPermit(pending!, signal), {
        status: 'denied',
        reason: 'not_committed',
      });
    });

    // Standalone (pre-composition) operations are the legitimate unbound predecessor state.
    const unboundReserved = async (task: string) => {
      const adm = admissionFor(w, task, '500000');
      const opened = await standaloneOpen(env.standaloneRt, env.auth, adm);
      assert.equal(opened.status, 'opened', show(opened));
      const opId = field(opened as object, 'operationId');
      const ri = attemptInputs(adm, opId, 1, '100000');
      const reserved = await standaloneReserve(
        env.standaloneRt,
        env.auth,
        opId,
        ri.binding,
        ri.quote,
      );
      assert.equal(reserved.status, 'reserved', show(reserved));
      return { adm, opId, ri, attemptId: field(reserved as object, 'attemptId') };
    };
    const refused = (value: { status: string; reason?: string }, reason: string) =>
      assert.deepEqual(value, {
        status: 'committed',
        value: { status: 'denied', reason },
      });

    await scenario('authorizeDispatch refuses an unbound Run', async () => {
      const u = await unboundReserved('run-auth-unbound');
      const before = await attemptRow(p, u.attemptId);
      refused(
        await financeTransaction(env.comp, (tx, fin) =>
          authorizeDispatch(tx, fin, env.auth, RUN, u.attemptId, u.ri.binding, u.ri.deadline),
        ),
        'run_unbound',
      );
      assert.deepEqual(await attemptRow(p, u.attemptId), before);
    });

    await scenario('authorizeDispatch refuses a mismatched Run', async () => {
      const bound = await prepBoundOp(env, w, 'run-auth-mismatch');
      const ri = attemptInputs(bound.adm, bound.opId, 1, '100000');
      const reserved = await composedReserve(env.comp, env.auth, bound.opId, ri.binding, ri.quote);
      assert.equal((reserved as { value?: { status?: string } }).value?.status, 'reserved', show(reserved));
      const attemptId = field(committed(reserved) as object, 'attemptId');
      const before = await attemptRow(p, attemptId);
      refused(
        await financeTransaction(env.comp, (tx, fin) =>
          authorizeDispatch(tx, fin, env.auth, OTHER_RUN, attemptId, ri.binding, ri.deadline),
        ),
        'run_mismatch',
      );
      assert.deepEqual(await attemptRow(p, attemptId), before);
    });

    await scenario('observeAttempt refuses an unbound Run', async () => {
      const u = await unboundReserved('run-obs-unbound');
      const signal = new AbortController().signal;
      const authorized = await standaloneAuthorize(
        env.standaloneRt,
        env.auth,
        u.attemptId,
        u.ri.binding,
        signal,
        new Date(Date.now() + 60_000).toISOString(),
      );
      assert.equal(authorized.status, 'authorized', show(authorized));
      env.sender.send(
        (authorized as { permit: DispatchPermit }).permit,
        u.ri.binding,
        signal,
        u.ri.wire,
      );
      const before = await attemptRow(p, u.attemptId);
      refused(
        await financeTransaction(env.comp, (tx, fin) =>
          observeAttempt(
            tx,
            fin,
            evidenceSource,
            RUN,
            u.attemptId,
            correlationOf(u.ri.binding),
            observationFor(u.ri.binding, { amount: '0.000010', effectId: 'eff-unbound' }),
          ),
        ),
        'run_unbound',
      );
      assert.deepEqual(await attemptRow(p, u.attemptId), before);
    });

    await scenario('observeAttempt refuses a mismatched Run', async () => {
      const dc = await toDispatchCommitted(env, w, 'run-obs-mismatch');
      const before = await attemptRow(p, dc.attemptId);
      refused(
        await financeTransaction(env.comp, (tx, fin) =>
          observeAttempt(
            tx,
            fin,
            evidenceSource,
            OTHER_RUN,
            dc.attemptId,
            correlationOf(dc.ri.binding),
            observationFor(dc.ri.binding, { amount: '0.000010', effectId: 'eff-mismatch' }),
          ),
        ),
        'run_mismatch',
      );
      assert.deepEqual(await attemptRow(p, dc.attemptId), before);
    });

    await scenario(
      'publicationClearance cleared after close, settlement, acknowledgement, and lane resume',
      async () => {
        const { adm, opId, ri, attemptId } = await toDispatchCommitted(
          env,
          w,
          'clr-held',
        );
        await financeTransaction(env.comp, (tx, fin) =>
          observeAttempt(
            tx,
            fin,
            evidenceSource,
            RUN,
            attemptId,
            correlationOf(ri.binding),
            observationFor(ri.binding, {
              amount: '0.5',
              effectId: `eff-${ri.binding.physicalDispatchKey}`,
            }),
          ),
        );
        assert.equal((await attemptRow(p, attemptId)).state, 'settled');
        await financeTransaction(env.comp, (tx, fin) =>
          closeOperation(tx, fin, trustedClose(adm), opId, 'clr-held close'),
        );
        assert.deepEqual(
          await financeTransaction(env.comp, (tx, fin) =>
            publicationClearance(tx, fin, opId),
          ),
          {
            status: 'committed',
            value: { status: 'blocked', reason: 'open_incident' },
          },
        );
        const lane0 = await laneRevision(p, w.laneId);
        const incident = (
          await rows<{ id: string }>(
            p,
            `SELECT o.id FROM usage_observation o WHERE o.attempt_id = $1 AND o.requires_hold ORDER BY o.observed_at DESC LIMIT 1`,
            [attemptId],
          )
        )[0]!;
        assert.equal(
          (
            await executeAdminCommand(
              env.op,
              operatorAuthority,
              cmd({
                kind: 'acknowledge_incident',
                laneId: w.laneId,
                attemptId,
                incidentId: incident.id,
                expectedRevision: lane0.revision,
              }),
            )
          ).status,
          'applied',
        );
        assert.deepEqual(
          await financeTransaction(env.comp, (tx, fin) =>
            publicationClearance(tx, fin, opId),
          ),
          {
            status: 'committed',
            value: { status: 'blocked', reason: 'open_incident' },
          },
        );
        assert.equal(
          (
            await executeAdminCommand(
              env.op,
              operatorAuthority,
              cmd({
                kind: 'resume_lane',
                laneId: w.laneId,
                expectedRevision: lane0.revision,
              }),
            )
          ).status,
          'applied',
        );
        assert.deepEqual(
          await financeTransaction(env.comp, (tx, fin) =>
            publicationClearance(tx, fin, opId),
          ),
          {
            status: 'committed',
            value: { status: 'cleared' },
          },
        );
        const inspect = await financeTransaction(env.comp, (tx, fin) =>
          inspectOperation(tx, fin, { by: 'id', operationId: opId }, {
            actorId: w.actorId,
            accountId: w.accountId,
            purpose: 'fixture-purpose',
          }),
        );
        assert.equal(inspect.status, 'committed');
        assert.equal(inspect.value?.held, false);
      },
    );

    await scenario('T0 lock-hold harness records p50/p99 (no threshold)', async () => {
      const runs = [1, 8, 32] as const;
      for (const n of runs) {
        const durations: number[] = [];
        await Promise.all(
          Array.from({ length: n }, async (_, i) => {
            const start = performance.now();
            const r = await financeTransaction(env.comp, async (tx, fin) => {
              for (let step = 0; step < 30; step += 1) {
                await tx.execute(sql`select 1`);
                void fin;
              }
              return i;
            });
            assert.equal(r.status, 'committed');
            durations.push(performance.now() - start);
          }),
        );
        durations.sort((a, b) => a - b);
        const p50 = percentile(durations, 50);
        const p99 = percentile(durations, 99);
        console.info(
          `T0 lock-hold harness N=${n} p50=${p50.toFixed(2)}ms p99=${p99.toFixed(2)}ms`,
        );
      }
    });

    // Last: an amount conflict holds the single lane until an invoice correction (never acknowledgeable here).
    await scenario(
      'observeAttempt races closeOperation: one charge; amount_conflict is not a second charge',
      async () => {
        const runRace = async (observeFirst: boolean) => {
          const { adm, opId, ri, attemptId } = await toDispatchCommitted(
            env,
            w,
            `race-${observeFirst ? 'obs' : 'close'}-${randomUUID().slice(0, 8)}`,
          );
          const trust = trustedClose(adm);
          const observeTx = () =>
            financeTransaction(env.comp, (tx, fin) =>
              observeAttempt(
                tx,
                fin,
                evidenceSource,
                RUN,
                attemptId,
                correlationOf(ri.binding),
                observationFor(ri.binding, {
                  amount: '0.000100',
                  effectId: `eff-${ri.binding.physicalDispatchKey}`,
                }),
              ),
            );
          const closeTx = () =>
            financeTransaction(env.comp, (tx, fin) =>
              closeOperation(tx, fin, trust, opId, 'race-close'),
            );
          await Promise.all(
            observeFirst ? [observeTx(), closeTx()] : [closeTx(), observeTx()],
          );
          return { adm, opId, ri, attemptId };
        };
        const first = await runRace(true);
        const second = await runRace(false);
        for (const ctx of [first, second]) {
          const sum = (
            await rows<{ s: string }>(
              p,
              `SELECT coalesce(sum(ceil(actual_usd * 1000000)), 0)::text AS s FROM usage_attempt WHERE operation_id = $1 AND actual_usd IS NOT NULL`,
              [ctx.opId],
            )
          )[0]!.s;
          assert.ok(
            BigInt(sum) <= 100000n,
            `at most one booked charge per operation (${sum})`,
          );
          if ((await attemptRow(p, ctx.attemptId)).state === 'dispatch_committed') {
            await financeTransaction(env.comp, (tx, fin) =>
              observeAttempt(
                tx,
                fin,
                evidenceSource,
                RUN,
                ctx.attemptId,
                correlationOf(ctx.ri.binding),
                observationFor(ctx.ri.binding, {
                  amount: '0.000100',
                  effectId: `eff-${ctx.ri.binding.physicalDispatchKey}`,
                  tag: 'book',
                }),
              ),
            );
          }
          await financeTransaction(env.comp, (tx, fin) =>
            observeAttempt(
              tx,
              fin,
              evidenceSource,
              RUN,
              ctx.attemptId,
              correlationOf(ctx.ri.binding),
              observationFor(ctx.ri.binding, {
                amount: '0.000999',
                effectId: `eff-${ctx.ri.binding.physicalDispatchKey}`,
                tag: 'conflict',
              }),
            ),
          );
          const row = await attemptRow(p, ctx.attemptId);
          const beforeConflict = row.actual_usd;
          assert.ok((await holdReasons(p, ctx.attemptId)).includes('amount_conflict'));
          assert.equal(
            (await attemptRow(p, ctx.attemptId)).actual_usd,
            beforeConflict,
            'conflicting observation does not book a second charge',
          );
        }
      },
    );


});