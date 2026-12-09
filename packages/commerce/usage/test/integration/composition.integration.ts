// Native composition qualification (G02). SOURCE ONLY: disposable PostgreSQL 18; serial.
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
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
  const scopes: Array<['platform' | 'account', string]> = [
    ['platform', 'platform'],
    ['account', w.accountId],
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
    }>(p, `SELECT state, actual_usd::text FROM usage_attempt WHERE id = $1`, [
      id,
    ])
  )[0]!;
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

async function composedOpen(db: D, auth: Authority, adm: Admission) {
  return financeTransaction(db, (tx, fin) => openOperation(tx, fin, auth, adm));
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

const proposal = (capMicrousd: bigint) => ({
  capability: 'chat',
  routeId: ROUTE.routeId,
  providerId: ROUTE.providerId,
  modelId: ROUTE.modelId,
  purpose: 'fixture-purpose',
  capMicrousd,
});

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
  assert.equal(
    (opened as { value?: { status?: string } }).value?.status,
    'opened',
    JSON.stringify(opened),
  );
  const opId = field(committed(opened) as object, 'operationId');
  await financeTransaction(env.comp, (tx, fin) => bindRun(tx, fin, opId, RUN));
  return { adm, opId };
}

async function toDispatchCommitted(
  env: { comp: D; auth: Authority; sender: FakeSender },
  w: World,
  taskId: string,
  caps: { operation: string; attempt: string } = {
    operation: '500000',
    attempt: '100000',
  },
) {
  const { adm, opId } = await prepBoundOp(env, w, taskId, caps.operation);
  const ri = attemptInputs(adm, opId, 1, caps.attempt);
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

async function holdReasons(p: Profile, attemptId: string): Promise<string[]> {
  const r = await rows<{ reason: string }>(
    p,
    `SELECT m->>'value' AS reason FROM usage_observation o, jsonb_array_elements(o.evidence->'measurements') m WHERE o.attempt_id = $1 AND o.requires_hold AND m->>'name' = 'hold_reason' ORDER BY o.observed_at, o.id`,
    [attemptId],
  );
  return r.map((x) => x.reason);
}

function percentile(sorted: number[], p: number): number {
  if (sorted.length === 0) {
    return 0;
  }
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
  const only = process.env.G02_ONLY
    ? new RegExp(process.env.G02_ONLY)
    : undefined;
  const scenario = (
    name: string,
    body: () => Promise<void>,
    world: {
      platformLifetime: string;
      accountLifetime: string;
    } = DEFAULT_WORLD,
  ) =>
    t.test(name, { skip: only !== undefined && !only.test(name) }, async () => {
      assert.equal(
        halted,
        undefined,
        `fixture cleanup failed earlier: ${String(halted)}`,
      );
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
              setTimeout(
                () => reject(new Error('pool close timed out')),
                10_000,
              ).unref(),
            ),
          ]).catch((e) => (cleanup ??= e));
        }
        await p.cleanup().catch((e) => (cleanup ??= e));
        if (role) {
          await role.drop(admin.client).catch((e) => (cleanup ??= e));
        }
        if (cleanup !== undefined) {
          halted = cleanup;
        }
        if (failure === undefined && cleanup !== undefined) {
          failure = cleanup;
        }
      }
      if (failure !== undefined) {
        throw failure;
      }
    });

  await scenario(
    'game_runtime refuses composed usage transactions (0001 unchanged)',
    async () => {
      const adm = admissionFor(w, 'gr-refuse', '500000');
      const open = await financeTransaction(env.gameRt, (tx, fin) =>
        openOperation(tx, fin, env.auth, adm),
      );
      assert.deepEqual(open, {
        status: 'denied',
        reason: 'transaction_failed',
      });
    },
  );

  await scenario(
    'Handle and boundary: forged or misuse refuses with no row changes',
    async () => {
      w = await refresh(p, w);
      const before = await usageCounts(p);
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
      caught = '';
      try {
        await financeTransaction(env.comp, async (tx) => {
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
      caught = '';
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
    },
  );

  await scenario(
    'Ambiguous commit after the server: commitUnknown, not_committed claim, readback',
    async () => {
      w = await refresh(p, w);
      const adm = admissionFor(w, 'amb-1', '500000');
      const opened = await composedOpen(env.comp, env.auth, adm);
      assert.equal(opened.status, 'committed', JSON.stringify(opened));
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
        if (result.status === 'dispatchCommitted') {
          pending = result.pending;
        }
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
      const read1 = await financeTransaction(env.comp, async (tx) => {
        const row = await tx
          .select({ state: tables.usageAttempt.state })
          .from(tables.usageAttempt)
          .where(sql`${tables.usageAttempt.id} = ${attemptId}`);
        return row[0]?.state;
      });
      assert.equal(read1.status, 'committed');
      assert.equal(read1.value, 'dispatch_committed');
      const again = await composedAuthorize(env.comp, env.auth, attemptId, ri);
      assert.deepEqual(again, {
        status: 'committed',
        value: { status: 'denied', reason: 'not_reserved' },
      });
    },
  );

  await scenario(
    'Ambiguous commit before the server: commitUnknown and the attempt stays reserved',
    async () => {
      w = await refresh(p, w);
      const adm2 = admissionFor(w, 'amb-2', '500000');
      const o2 = await composedOpen(env.comp, env.auth, adm2);
      assert.equal(o2.status, 'committed', JSON.stringify(o2));
      assert.equal(
        (o2 as { value?: { status?: string } }).value?.status,
        'opened',
        show(o2),
      );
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
    },
  );

  await scenario(
    'T2 permit: one dispatchCommitted and one claimable permit under race',
    async () => {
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
    },
  );

  await scenario(
    'Fresh dispatch authority: revoked, drift and disabled lane',
    async () => {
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
        return {
          adm,
          ri,
          attemptId: field(committed(r) as object, 'attemptId'),
        };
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
      assert.equal(driftReason, 'authority_drift', JSON.stringify(drift));
      assert.equal((await attemptRow(p, r2.attemptId)).state, 'reserved');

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
        {
          kind: 'configure_lane',
          routeApprovals: [{ ...ROUTE }],
          disable: false,
        },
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
    },
  );

  await scenario(
    'Caller rollback in T2 leaves reserved; releaseReserved recovers',
    async () => {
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
      assert.deepEqual(
        await rows(
          p,
          `SELECT kind FROM usage_observation WHERE attempt_id = $1`,
          [attemptId],
        ),
        [{ kind: 'release_reserved' }],
      );
    },
  );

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
      reserveAttempt(tx, fin, env.auth, OTHER_RUN, opId, ri.binding, ri.quote),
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
    assert.deepEqual(committed(rel2), {
      status: 'denied',
      reason: 'not_reserved',
    });
    assert.deepEqual(
      await rows(
        p,
        `SELECT kind FROM usage_observation WHERE attempt_id = $1`,
        [attemptId],
      ),
      [{ kind: 'release_reserved' }],
    );
    assert.equal((await attemptRow(p, attemptId)).state, 'released');
  });

  await scenario(
    'Lock order: finance lock timeout refuses with no writes',
    async () => {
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
    },
  );

  await scenario(
    'Clearance blocks and clears with inspectOperation agreement',
    async () => {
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
      const authorized = await composedAuthorize(
        env.comp,
        env.auth,
        attemptId,
        ri,
      );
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
    },
  );

  await scenario(
    'Sponsored lifetime allowance and combined affordability',
    async () => {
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
      assert.equal(ok.status, 'committed', show(ok));
      assert.equal(
        (ok as { value?: { status?: string } }).value?.status,
        'opened',
        show(ok),
      );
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
        laneId: w.laneId,
        storyId: w.storyId,
        scopeRevisions: w.scopeRevisions,
      };
      // With the 1500000 operation held, 400000 fits alone but two of 600000 do not.
      assert.deepEqual(
        await financeTransaction(env.comp, (tx, fin) =>
          checkCombinedAffordability(tx, fin, facts, [proposal(400000n)], 'scripted'),
        ),
        { status: 'committed', value: { status: 'affordable' } },
      );
      const combo = await financeTransaction(env.comp, (tx, fin) =>
        checkCombinedAffordability(tx, fin, facts, [
          proposal(600000n),
          proposal(600000n),
        ], 'scripted'),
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
    },
    { platformLifetime: '10000000', accountLifetime: '5000000' },
  );

  await scenario(
    'Lock order: caller row lock vs standalone open, both orders',
    async () => {
      const opened = (
        r: { status: string; value?: unknown } | { status: string },
      ) => {
        const value = (r as { value?: { status?: string } }).value;
        // Standalone results are the value itself; composed results wrap it.
        return (value ?? r) as { status?: string };
      };
      const composedBody = (gate?: {
        entered: () => void;
        wait: Promise<void>;
      }) => {
        const adm = admissionFor(
          w,
          `ord-c-${randomUUID().slice(0, 8)}`,
          '300000',
        );
        return financeTransaction(env.comp, async (tx, fin) => {
          await lockActorAndPayer(tx, fin, w.actorId);
          if (gate) {
            gate.entered();
            await gate.wait;
          }
          return openOperation(tx, fin, env.auth, adm);
        });
      };
      const standaloneBody = () =>
        standaloneOpen(
          env.standaloneRt,
          env.auth,
          admissionFor(w, `ord-s-${randomUUID().slice(0, 8)}`, '300000'),
        );
      const withTimeout = async <T>(work: Promise<T>, label: string) =>
        Promise.race([
          work,
          new Promise<never>((_, reject) =>
            setTimeout(
              () => reject(new Error(`deadlock? ${label}`)),
              12_000,
            ).unref(),
          ),
        ]);
      const operationCount = async () => (await usageCounts(p)).operations;

      // Order 1, held: the composed body owns the actor key (inside the finance lock) while
      // the standalone open is observed waiting in PostgreSQL; then both must finish.
      let entered!: () => void;
      const inside = new Promise<void>((r) => (entered = r));
      let release!: () => void;
      const wait = new Promise<void>((r) => (release = r));
      const composed = composedBody({ entered, wait });
      let standalone: ReturnType<typeof standaloneBody> | undefined;
      try {
        await inside;
        standalone = standaloneBody();
        await waitBlocked(admin, 'fx-standalone');
      } finally {
        release();
      }
      const [c1, s1] = await withTimeout(
        Promise.all([composed, standalone!]),
        'composed holds',
      );
      assert.equal(c1.status, 'committed', show(c1));
      assert.equal(opened(c1 as never).status, 'opened', show(c1));
      assert.equal(opened(s1 as never).status, 'opened', show(s1));
      assert.equal(await operationCount(), 2);

      // Order 2: a plain race, with each result asserted (a deadlock victim returns a
      // `transaction_failed` denial, which must not pass).
      const [c2, s2] = await withTimeout(
        Promise.all([composedBody(), standaloneBody()]),
        'parallel',
      );
      assert.equal(opened(c2 as never).status, 'opened', show(c2));
      assert.equal(opened(s2 as never).status, 'opened', show(s2));
      assert.equal(await operationCount(), 4);
    },
  );

  // The ordered predicates: operation_open, attempt_in_flight, open_incident, pending_nonzero.
  // A closed operation can hold an unsent reserved attempt or pending money without an attempt
  // in flight only in the pure decision table (clearance.test.ts); natively the liability that
  // outlives close is a dispatched attempt, so dispatch before closing.
  const clearanceIs = async (opId: string, reason: string) =>
    assert.deepEqual(
      await financeTransaction(env.comp, (tx, fin) =>
        publicationClearance(tx, fin, opId),
      ),
      { status: 'committed', value: { status: 'blocked', reason } },
    );
  const closeUnder = async (
    adm: Parameters<typeof trustedClose>[0],
    opId: string,
  ) => {
    const closed = await financeTransaction(env.comp, (tx, fin) =>
      closeOperation(tx, fin, trustedClose(adm), opId, 'fixture close'),
    );
    assert.equal(closed.status, 'committed', show(closed));
  };

  await scenario(
    'publicationClearance blocks an open operation, then a dispatched attempt after close',
    async () => {
      const dc = await toDispatchCommitted(env, w, 'clr-dc');
      assert.equal(
        (await attemptRow(p, dc.attemptId)).state,
        'dispatch_committed',
      );
      await clearanceIs(dc.opId, 'operation_open');
      await closeUnder(dc.adm, dc.opId);
      await clearanceIs(dc.opId, 'attempt_in_flight');
    },
  );

  await scenario(
    'publicationClearance blocks an uncertain attempt after close',
    async () => {
      const dc = await toDispatchCommitted(env, w, 'clr-unc');
      const observed = await financeTransaction(env.comp, (tx, fin) =>
        observeAttempt(
          tx,
          fin,
          evidenceSource,
          RUN,
          dc.attemptId,
          correlationOf(dc.ri.binding),
          observationFor(dc.ri.binding, { amount: '-1', effectId: 'eff-bad' }),
        ),
      );
      assert.equal(observed.status, 'committed', show(observed));
      assert.equal((await attemptRow(p, dc.attemptId)).state, 'uncertain');
      await closeUnder(dc.adm, dc.opId);
      await clearanceIs(dc.opId, 'attempt_in_flight');
    },
  );

  const publishAccountRules = async (
    rules: Array<ReturnType<typeof LIFETIME>>,
  ) => {
    const revision = (
      await rows<{ r: string }>(
        p,
        `SELECT max(revision)::text AS r FROM usage_policy_revision WHERE scope_kind = 'account' AND scope_key = $1`,
        [w.accountId],
      )
    )[0]!.r;
    const published = await executeAdminCommand(
      env.op,
      operatorAuthority,
      cmd({
        kind: 'publish_policy',
        laneId: w.laneId,
        scopeKind: 'account',
        scopeKey: w.accountId,
        expectedRevision: revision,
        rules,
      }),
    );
    assert.equal(published.status, 'applied', show(published));
    w = await refresh(p, w);
  };

  await scenario(
    'Sponsored lowering below a settled charge refuses new admission and keeps the ledger',
    async () => {
      // A real settled synthetic charge of exactly 100000 micro-USD.
      const dc = await toDispatchCommitted(env, w, 'sp-settle');
      const settled = await financeTransaction(env.comp, (tx, fin) =>
        observeAttempt(
          tx,
          fin,
          evidenceSource,
          RUN,
          dc.attemptId,
          correlationOf(dc.ri.binding),
          observationFor(dc.ri.binding, {
            amount: '0.100000',
            effectId: 'eff-sp-settle',
          }),
        ),
      );
      assert.equal(settled.status, 'committed', show(settled));
      const booked = await rows<{ state: string; usd: string }>(
        p,
        `SELECT state, actual_usd::text AS usd FROM usage_attempt WHERE id = $1`,
        [dc.attemptId],
      );
      assert.deepEqual(booked, [{ state: 'settled', usd: '0.1' }]);
      await closeUnder(dc.adm, dc.opId); // the unused cap is no longer held
      await publishAccountRules([
        LIFETIME('a-life', '400000000'),
        LIFETIME('sponsored-lifetime', '50000'),
      ]);
      const before = await usageCounts(p);
      assert.deepEqual(
        await composedOpen(
          env.comp,
          env.auth,
          admissionFor(w, 'sp-after-lower', '10000'),
        ),
        {
          status: 'committed',
          value: { status: 'denied', reason: 'rule_headroom' },
        },
      );
      assert.deepEqual(await usageCounts(p), before);
      assert.deepEqual(
        await rows(
          p,
          `SELECT state, actual_usd::text AS usd FROM usage_attempt WHERE id = $1`,
          [dc.attemptId],
        ),
        booked,
      );
    },
  );

  await scenario(
    'Sponsored held-unknown reservation keeps its allowance and refuses same-lane admission',
    async () => {
      await publishAccountRules([
        LIFETIME('a-life', '400000000'),
        LIFETIME('sponsored-lifetime', '1000000'),
      ]);
      const dc = await toDispatchCommitted(env, w, 'sp-held', {
        operation: '800000',
        attempt: '800000',
      });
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
      assert.equal(observed.status, 'committed', show(observed));
      assert.equal((await attemptRow(p, dc.attemptId)).state, 'uncertain');
      await closeUnder(dc.adm, dc.opId); // closing does not release the uncertain reservation
      const inspected = await financeTransaction(env.comp, (tx, fin) =>
        inspectOperation(
          tx,
          fin,
          { by: 'id', operationId: dc.opId },
          {
            actorId: w.actorId,
            accountId: w.accountId,
            purpose: 'fixture-purpose',
          },
        ),
      );
      assert.equal(inspected.status, 'committed');
      assert.equal(
        (
          inspected as {
            value: { totals: { pendingMicrousd: bigint | string } };
          }
        ).value.totals.pendingMicrousd.toString(),
        '800000',
      );
      const facts = {
        accountId: w.accountId,
        laneId: w.laneId,
        storyId: w.storyId,
        scopeRevisions: w.scopeRevisions,
      };
      const before = await usageCounts(p);
      const affordability = (caps: bigint[]) =>
        financeTransaction(env.comp, (tx, fin) =>
          checkCombinedAffordability(
            tx,
            fin,
            facts,
            caps.map(proposal),
            'scripted',
          ),
        );
      assert.deepEqual(await affordability([200000n]), {
        status: 'committed',
        value: { status: 'affordable' },
      });
      assert.deepEqual(await affordability([200001n]), {
        status: 'committed',
        value: { status: 'denied', reason: 'rule_headroom' },
      });
      // A separate guarantee: single-flight admission refuses before any money check.
      assert.deepEqual(
        await composedOpen(
          env.comp,
          env.auth,
          admissionFor(w, 'sp-held-next', '100000'),
        ),
        {
          status: 'committed',
          value: { status: 'denied', reason: 'unresolved_effect' },
        },
      );
      assert.deepEqual(await usageCounts(p), before);
    },
  );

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

  const refusedRelease = async (
    attemptId: string,
    run: RunRef,
    reason: string,
  ) => {
    const before = await attemptRow(p, attemptId);
    assert.deepEqual(
      await financeTransaction(env.comp, (tx, fin) =>
        releaseReserved(tx, fin, run, attemptId, 'refused'),
      ),
      { status: 'committed', value: { status: 'denied', reason } },
    );
    assert.deepEqual(await attemptRow(p, attemptId), before);
  };

  await scenario(
    'releaseReserved refused from dispatch_committed',
    async () => {
      const dc = await toDispatchCommitted(env, w, 'rel-dc');
      assert.equal(
        (await attemptRow(p, dc.attemptId)).state,
        'dispatch_committed',
      );
      await refusedRelease(dc.attemptId, RUN, 'not_reserved');
    },
  );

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

  await scenario(
    'releaseReserved refused for a foreign Run from reserved',
    async () => {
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
    },
  );

  await scenario(
    'lockActorAndPayer refuses zero, duplicate, and disabled payer accounts',
    async () => {
      const denied = {
        status: 'denied',
        reason: 'account_unavailable',
      } as const;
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
        await composedReserve(env.comp, env.auth, opId, ri.binding, ri.quote),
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
        if (a.status === 'dispatchCommitted') {
          pending = a.pending;
        }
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
  const refused = (
    value: { status: string; reason?: string },
    reason: string,
  ) =>
    assert.deepEqual(value, {
      status: 'committed',
      value: { status: 'denied', reason },
    });

  await scenario('authorizeDispatch refuses an unbound Run', async () => {
    const u = await unboundReserved('run-auth-unbound');
    const before = await attemptRow(p, u.attemptId);
    refused(
      await financeTransaction(env.comp, (tx, fin) =>
        authorizeDispatch(
          tx,
          fin,
          env.auth,
          RUN,
          u.attemptId,
          u.ri.binding,
          u.ri.deadline,
        ),
      ),
      'run_unbound',
    );
    assert.deepEqual(await attemptRow(p, u.attemptId), before);
  });

  await scenario('authorizeDispatch refuses a mismatched Run', async () => {
    const bound = await prepBoundOp(env, w, 'run-auth-mismatch');
    const ri = attemptInputs(bound.adm, bound.opId, 1, '100000');
    const reserved = await composedReserve(
      env.comp,
      env.auth,
      bound.opId,
      ri.binding,
      ri.quote,
    );
    assert.equal(
      (reserved as { value?: { status?: string } }).value?.status,
      'reserved',
      show(reserved),
    );
    const attemptId = field(committed(reserved) as object, 'attemptId');
    const before = await attemptRow(p, attemptId);
    refused(
      await financeTransaction(env.comp, (tx, fin) =>
        authorizeDispatch(
          tx,
          fin,
          env.auth,
          OTHER_RUN,
          attemptId,
          ri.binding,
          ri.deadline,
        ),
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
          observationFor(u.ri.binding, {
            amount: '0.000010',
            effectId: 'eff-unbound',
          }),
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
          observationFor(dc.ri.binding, {
            amount: '0.000010',
            effectId: 'eff-mismatch',
          }),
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
      assert.equal(inspect.status, 'committed');
      assert.equal(inspect.value?.held, false);
    },
  );

  await scenario(
    'T0 lock-hold harness records p50/p99 (no threshold)',
    async () => {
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
    },
  );

  // Settlement and close each take the finance lock first, so their order is decided by who
  // holds it: the first transaction holds it behind a gate until the second is observed
  // waiting in PostgreSQL, then both complete in that exact order.
  const settlementAndClose = async (first: 'observe' | 'close') => {
    const dc = await toDispatchCommitted(env, w, `race-${first}`);
    const trust = trustedClose(dc.adm);
    const effectId = `eff-${dc.ri.binding.physicalDispatchKey}`;
    const observe = (
      tx: Parameters<typeof assertActive>[1],
      fin: FinanceLock,
    ): Promise<unknown> =>
      observeAttempt(
        tx,
        fin,
        evidenceSource,
        RUN,
        dc.attemptId,
        correlationOf(dc.ri.binding),
        observationFor(dc.ri.binding, { amount: '0.000100', effectId }),
      );
    const close = (
      tx: Parameters<typeof assertActive>[1],
      fin: FinanceLock,
    ): Promise<unknown> =>
      closeOperation(tx, fin, trust, dc.opId, 'race-close');
    const [firstOp, secondOp] =
      first === 'observe' ? [observe, close] : [close, observe];

    let entered!: () => void;
    const inside = new Promise<void>((r) => (entered = r));
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    const one = financeTransaction(env.comp, async (tx, fin) => {
      const r = await firstOp(tx, fin);
      entered();
      await gate;
      return r;
    });
    let two: Promise<FinanceResult<unknown>> | undefined;
    try {
      await inside;
      two = financeTransaction(env.comp, (tx, fin) => secondOp(tx, fin));
      await waitBlocked(admin, 'composition-rt');
    } finally {
      release();
    }
    const [r1, r2] = await Promise.all([one, two!]);
    assert.equal(r1.status, 'committed', show(r1));
    assert.equal(r2.status, 'committed', show(r2));

    // Exactly one final booked charge of exactly 100 micro-USD, a closed operation, nothing pending.
    assert.deepEqual(
      await rows(
        p,
        `SELECT state, actual_usd::text AS usd FROM usage_attempt WHERE operation_id = $1`,
        [dc.opId],
      ),
      [{ state: 'settled', usd: '0.0001' }],
    );
    assert.equal(
      (
        await rows<{ closed: boolean }>(
          p,
          `SELECT closed_to_new_at IS NOT NULL AS closed FROM usage_operation WHERE id = $1`,
          [dc.opId],
        )
      )[0]!.closed,
      true,
    );
    const inspected = await financeTransaction(env.comp, (tx, fin) =>
      inspectOperation(
        tx,
        fin,
        { by: 'id', operationId: dc.opId },
        {
          actorId: w.actorId,
          accountId: w.accountId,
          purpose: 'fixture-purpose',
        },
      ),
    );
    assert.equal(inspected.status, 'committed');
    assert.equal(
      (
        inspected as { value: { totals: { pendingMicrousd: bigint | string } } }
      ).value.totals.pendingMicrousd.toString(),
      '0',
    );

    // A different amount for the same effect is a conflict, never a second charge.
    const booked = await rows(
      p,
      `SELECT state, actual_usd::text AS usd FROM usage_attempt WHERE operation_id = $1`,
      [dc.opId],
    );
    const before = await usageCounts(p);
    await financeTransaction(env.comp, (tx, fin) =>
      observeAttempt(
        tx,
        fin,
        evidenceSource,
        RUN,
        dc.attemptId,
        correlationOf(dc.ri.binding),
        observationFor(dc.ri.binding, {
          amount: '0.000999',
          effectId,
          tag: 'conflict',
        }),
      ),
    );
    assert.deepEqual(await holdReasons(p, dc.attemptId), ['amount_conflict']);
    assert.deepEqual(
      await rows(
        p,
        `SELECT state, actual_usd::text AS usd FROM usage_attempt WHERE operation_id = $1`,
        [dc.opId],
      ),
      booked,
    );
    const after = await usageCounts(p);
    // The disagreeing evidence is kept, together with one held `conflict` observation.
    assert.equal(
      after.observations,
      before.observations + 2,
      show({ before, after }),
    );
    assert.deepEqual(
      await rows(
        p,
        `SELECT kind, requires_hold FROM usage_observation WHERE attempt_id = $1 AND requires_hold`,
        [dc.attemptId],
      ),
      [{ kind: 'conflict', requires_hold: true }],
    );
    assert.equal(after.attempts, before.attempts);
  };

  await scenario(
    'Settlement then close: one booked charge; amount_conflict is not a second charge',
    () => settlementAndClose('observe'),
  );
  await scenario(
    'Close then settlement: one booked charge; amount_conflict is not a second charge',
    () => settlementAndClose('close'),
  );
});
