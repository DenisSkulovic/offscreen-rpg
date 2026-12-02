/**
 * Bounded observation and publication-only scheduling plus the trusted composition factory
 * (D6-E1-11 T03; CONSTRUCTION 3 factory ABI and 4.2 single-row recovery scheduler; RECOVERY 3;
 * SCHEMA 3 step 6 reconciler tail).
 *
 * `recovery.nextDue` owns the single due-action selection and the durable reservation of each
 * action: a limit-1 locator by DB clock (no execution lock), then one `reconcile` transaction in
 * the shared lock order that rechecks the locator version/due and decides from the locked row.
 * No RPC happens here and no lock spans an RPC. Publication reservations mint the once-use
 * permit only after a confirmed commit; an unknown commit yields no action and no permit.
 * Observation and publication lanes have independent counters and horizons: an expired
 * observation horizon never clears an eligible publication lane, `pub_until` is initialized
 * once and never rearmed, and a third attempt or expired window only closes the due row.
 */
import { randomUUID } from 'node:crypto';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { and, asc, eq, isNotNull, lte, sql } from 'drizzle-orm';
import type { Database } from '@offscreen/db';
import { createManagedOutbox } from '@offscreen/outbox/managed-relay';
import { isLocalId, isSha256 } from '../contracts/identity.js';
import type { LocalId, NativeRunId, Sha256 } from '../contracts/identity.js';
import type { NativeRouteTuple } from '../contracts/tuples.js';
import { FIXTURE_QUEUE, FIXTURE_WORKFLOW_TYPE } from '../contracts/identity.js';
import { storyExecution } from '../persistence/execution.js';
import { storyExecutionDelivery } from '../persistence/delivery.js';
import type { Binding, FixtureAuthorityPort, Reason, Tx } from './authority.js';
import { createDelivery } from './delivery.js';
import { createDispatch } from './dispatch.js';
import { createSnapshotBook } from './dispatch-types.js';
import type {
  DispatchSnapshot,
  ExecutionPhase,
  HostRoute,
  NativeOrigin,
  OpRef,
  PreparedRef,
  PresentedRef,
  PublicationReceipt,
  ResultRef,
  SnapshotBook,
} from './dispatch-types.js';
import { CustodyRefusal } from './errors.js';
import { gate } from './gate.js';
import { createInitialization, FIXTURE_TOPIC } from './initialize.js';
import { createInvocations } from './invocations.js';
import { casExecution, createLocks } from './lock.js';
import type { ExecutionRow, LockedExecution, Locks } from './lock.js';
import { diagnosticPolicy, storyExecutionPolicies } from './policy.js';
import { createPublication } from './publication.js';
import type { Publication, PublicationPermit } from './publication.js';

export type { PublicationPermit };

/** Result of one exact bound-Run read by the trusted transport (outside any SQL). */
export type BoundObservation = Readonly<{
  snapshot: DispatchSnapshot;
  kind: 'running' | 'terminal' | 'unavailable' | 'mismatch';
}>;

export type DueAction =
  | Readonly<{ kind: 'idle' }>
  | Readonly<{
      kind: 'observe';
      snapshot: DispatchSnapshot;
      budgetMs: number;
    }>
  | Readonly<{
      kind: 'publish';
      result: ResultRef;
      permit: PublicationPermit;
    }>
  | Readonly<{ kind: 'settled' }>;

export interface Recovery {
  nextDue(): Promise<DueAction>;
  applyBoundObservation(
    observation: BoundObservation,
  ): Promise<'applied' | 'stale'>;
  finishPublication(
    result: ResultRef,
    permit: PublicationPermit,
    outcome: 'confirmed-rollback' | 'refused' | 'unknown',
  ): Promise<void>;
  /** Authentic recovery closure: exact historical receipt, or fresh mutation with a permit. */
  publish(
    result: ResultRef,
    permit: PublicationPermit | null,
  ): Promise<PublicationReceipt>;
  readReceipt(result: ResultRef): Promise<PublicationReceipt | null>;
}

export type RecoveryDeps = Readonly<{
  database: Pick<Database, 'transaction'>;
  authority: FixtureAuthorityPort;
  locks: Locks;
  snapshots: SnapshotBook;
  publication: Publication;
}>;

type Q = NodePgDatabase<Record<string, never>>;
const q = (tx: Tx): Q => tx as unknown as Q;

type DeliveryRow = typeof storyExecutionDelivery.$inferSelect;

const RPC_BUDGET_MS = 5_000;
const MAX_OBSERVATIONS = 121;
/** Observation cadence for count 1/2/3/4+ (RECOVERY 3). */
const OBSERVE_CADENCE_MS: readonly number[] = [5_000, 10_000, 20_000, 30_000];
const PUB_WINDOW_MS = 60_000;
const MAX_PUBLICATIONS = 3;
/** Spacing after the first / second publication reservation. */
const PUB_SPACING_MS: Readonly<Record<number, number>> = {
  1: 10_000,
  2: 20_000,
};

const LIVE_PHASES: ReadonlySet<string> = new Set([
  'executing',
  'sealing',
  'result-ready',
]);

function ms(d: Date | null): number | null {
  return d === null ? null : d.getTime();
}

function snapshotOf(row: ExecutionRow, dbNowMs: number): DispatchSnapshot {
  const route: NativeRouteTuple = [
    row.namespaceId as NativeRouteTuple[0],
    row.namespaceName,
    row.workflowId,
    FIXTURE_WORKFLOW_TYPE,
    FIXTURE_QUEUE,
    row.bundleSha as Sha256,
  ];
  return {
    scope: {
      ownerId: row.ownerId,
      campaignId: row.campaignId as LocalId,
      operationId: row.operationId as LocalId,
      missionId: row.missionId as LocalId,
      reservedSceneId: row.sceneId as LocalId,
    },
    captureSha: row.captureSha as Sha256,
    route,
    start: { bytes: row.startBytes, sha256: row.startSha as Sha256 },
    version: row.version,
    count: row.startCount,
    reservationId: row.reservationId as LocalId | null,
    reservedAtMs: ms(row.reservedAt),
    positiveSeen: row.positiveSeen,
    candidateRunId: row.candidateRunId as NativeRunId | null,
    runId: row.runId as NativeRunId | null,
    phase: row.phase as ExecutionPhase,
    reason: row.reason as Reason | null,
    dbNowMs,
    createdAtMs: row.createdAt.getTime(),
    startUntilMs: row.startUntil.getTime(),
    bindUntilMs: row.bindUntil.getTime(),
    nextStartAtMs: ms(row.nextStartAt),
    boundAtMs: ms(row.boundAt),
    executeUntilMs: ms(row.executeUntil),
    observeUntilMs: ms(row.observeUntil),
    terminalSeenAtMs: ms(row.terminalSeenAt),
    dueAtMs: ms(row.dueAt),
  };
}

function resultRefOf(row: ExecutionRow, d: DeliveryRow): ResultRef | null {
  if (
    d.status !== 'completed' ||
    d.bodySha === null ||
    d.sealSha === null ||
    d.resultSha === null ||
    d.bodyBytes === null ||
    d.sealBytes === null ||
    d.resultBytes === null
  ) {
    return null;
  }
  return Object.freeze({
    operationId: row.operationId as LocalId,
    missionId: row.missionId as LocalId,
    prepareSha: d.prepareSha as Sha256,
    deliveryId: d.deliveryId as LocalId,
    deliverySha: d.deliverySha as Sha256,
    bodySha: d.bodySha as Sha256,
    sealSha: d.sealSha as Sha256,
    resultSha: d.resultSha as Sha256,
  });
}

async function savedDelivery(
  tx: Tx,
  operationId: string,
): Promise<DeliveryRow | null> {
  const rows = await q(tx)
    .select()
    .from(storyExecutionDelivery)
    .where(eq(storyExecutionDelivery.operationId, operationId));
  if (rows.length > 1) throw new CustodyRefusal('conflict');
  return rows.length === 1 ? (rows[0] as DeliveryRow) : null;
}

/**
 * Close the due row; when the row is still in an executing-family phase also move it to the
 * exact held/uncertain obstruction (legal owner mark running -> held/uncertain first). Rows
 * already held/uncertain keep their original owner obstruction and private phase; no churn.
 */
async function closeWith(
  deps: Pick<RecoveryDeps, 'authority'>,
  tx: Tx,
  locked: LockedExecution,
  kind: 'held' | 'uncertain',
  reason: Reason,
): Promise<LockedExecution> {
  const { row, binding } = locked;
  if (LIVE_PHASES.has(row.phase)) {
    if (binding.phase === 'running') {
      await deps.authority.mark(tx, binding, {
        scope: binding.scope,
        captureSha: row.captureSha as Sha256,
        kind,
        reason,
      });
    }
    return casExecution(
      tx,
      locked,
      { phase: row.phase as ExecutionPhase },
      { phase: kind, reason, dueAt: null },
    );
  }
  return casExecution(
    tx,
    locked,
    { phase: row.phase as ExecutionPhase },
    { dueAt: null },
  );
}

type Decision =
  | Readonly<{ kind: 'idle' }>
  | Readonly<{ kind: 'settled' }>
  | Readonly<{
      kind: 'observe';
      row: ExecutionRow;
      nowMs: number;
      monoMs: number;
    }>
  | Readonly<{
      kind: 'publish';
      result: ResultRef;
      operationId: LocalId;
      resultSha: Sha256;
      reservationId: LocalId;
    }>;

export function createRecovery(deps: RecoveryDeps): Recovery {
  const { database, authority, locks, snapshots, publication } = deps;
  let inFlight = false;

  /** Publication reservation under the locks (count<3, window open, spacing elapsed). */
  async function reservePublication(
    tx: Tx,
    locked: LockedExecution,
  ): Promise<Decision> {
    const { row, binding, nowMs } = locked;
    const until = ms(row.pubUntil);
    if (until === null) throw new CustodyRefusal('conflict');
    const holdKind = row.phase === 'uncertain' ? 'uncertain' : 'held';
    // Expired window or exhausted count: close, preserve original obstruction. No rearm.
    if (nowMs >= until || row.pubCount >= MAX_PUBLICATIONS) {
      await closeWith(deps, tx, locked, holdKind, 'deadline');
      return { kind: 'settled' };
    }
    const next = ms(row.pubNextAt);
    if (row.pubCount > 0 && (next === null || nowMs < next)) {
      return { kind: 'idle' };
    }
    if (!binding.active) {
      await closeWith(deps, tx, locked, holdKind, 'authority-revoked');
      return { kind: 'settled' };
    }
    const d = await savedDelivery(tx, row.operationId);
    const ref = d === null ? null : resultRefOf(row, d);
    if (ref === null) {
      await closeWith(deps, tx, locked, holdKind, 'custody-conflict');
      return { kind: 'settled' };
    }
    const ownerPhase = row.phase === 'result-ready' ? 'running' : row.phase;
    if (
      (row.phase !== 'result-ready' &&
        row.phase !== 'held' &&
        row.phase !== 'uncertain') ||
      binding.phase !== ownerPhase
    ) {
      await closeWith(deps, tx, locked, holdKind, 'custody-conflict');
      return { kind: 'settled' };
    }
    // Full chain/disclosure verification from the derived (never caller-supplied) ref.
    let verified;
    try {
      verified = await publication.historical(tx, ref, publication.recovery);
    } catch (e) {
      if (!(e instanceof CustodyRefusal)) throw e;
      const reason: Reason =
        e.reason === 'disclosure' || e.reason === 'authority-revoked'
          ? 'authority-revoked'
          : 'custody-conflict';
      await closeWith(deps, tx, locked, holdKind, reason);
      return { kind: 'settled' };
    }
    if (verified.kind === 'published') return { kind: 'settled' };
    const reservationId = randomUUID() as LocalId;
    // Spacing is keyed by the count AFTER this reservation (1 -> 10 s, 2 -> 20 s, 3 -> none).
    const count = row.pubCount + 1;
    const spacing = PUB_SPACING_MS[count];
    const nextAt = spacing === undefined ? null : nowMs + spacing;
    const due = nextAt === null ? until : Math.min(nextAt, until);
    await casExecution(
      tx,
      locked,
      { phase: row.phase as ExecutionPhase, isNotNull: ['pubUntil'] },
      {
        pubCount: count,
        pubReservationId: reservationId,
        pubReservedAt: new Date(nowMs),
        pubNextAt: nextAt === null ? null : new Date(nextAt),
        dueAt: new Date(due),
      },
    );
    return {
      kind: 'publish',
      result: ref,
      operationId: row.operationId as LocalId,
      resultSha: ref.resultSha,
      reservationId,
    };
  }

  async function decide(
    tx: Tx,
    operationId: LocalId,
    version: number,
    hadPubWindow: boolean,
    monoMs: number,
  ): Promise<Decision> {
    const locked = await locks.lockExecution(
      tx,
      operationId,
      hadPubWindow ? 'publish' : 'observe',
    );
    const { row, binding, nowMs } = locked;
    if (row.version !== version || row.dueAt === null) return { kind: 'idle' };
    if (row.dueAt.getTime() > nowMs) return { kind: 'idle' };

    // Published/rejected/parked/unbound: no work, no reservations; clear the stale due row.
    if (
      row.runId === null ||
      row.phase === 'published' ||
      row.phase === 'rejected' ||
      row.phase === 'parked' ||
      row.phase === 'dispatching'
    ) {
      await casExecution(
        tx,
        locked,
        { phase: row.phase as ExecutionPhase },
        { dueAt: null },
      );
      return { kind: 'settled' };
    }
    const holdKind = row.phase === 'uncertain' ? 'uncertain' : 'held';
    // Revoked/stale authority: hold the exact obstruction once; no mutation or publication.
    if (!binding.active) {
      await closeWith(deps, tx, locked, holdKind, 'authority-revoked');
      return { kind: 'settled' };
    }
    // Publication lane is independent of the observation horizon once initialized.
    if (row.pubUntil !== null) return reservePublication(tx, locked);

    const obsUntil = ms(row.observeUntil);
    if (obsUntil === null) throw new CustodyRefusal('conflict');
    const terminal = row.terminalSeenAt !== null;
    const ended =
      terminal || nowMs >= obsUntil || row.observeCount >= MAX_OBSERVATIONS;
    if (!ended) {
      if (!LIVE_PHASES.has(row.phase)) {
        await casExecution(
          tx,
          locked,
          { phase: row.phase as ExecutionPhase },
          { dueAt: null },
        );
        return { kind: 'settled' };
      }
      const n = row.observeCount + 1;
      const step = OBSERVE_CADENCE_MS[Math.min(n, 4) - 1] as number;
      const updated = await casExecution(
        tx,
        locked,
        { phase: row.phase as ExecutionPhase, isNotNull: ['observeUntil'] },
        {
          observeCount: n,
          dueAt: new Date(Math.min(obsUntil, nowMs + step)),
        },
      );
      return { kind: 'observe', row: updated.row, nowMs, monoMs };
    }

    // Observation ended: terminal known -> held, unavailable/horizon/count -> uncertain.
    const kind = terminal ? 'held' : 'uncertain';
    const reason: Reason = terminal
      ? 'native-terminal'
      : 'observation-unavailable';
    const d = await savedDelivery(tx, row.operationId);
    const ref = d === null ? null : resultRefOf(row, d);
    const complete =
      ref !== null &&
      (row.phase === 'result-ready' ||
        row.phase === 'held' ||
        row.phase === 'uncertain');
    if (!complete) {
      // Incomplete result: no new effect/body/seal, due null, preserve pending receipts.
      await closeWith(deps, tx, locked, kind, reason);
      return { kind: 'settled' };
    }
    // Complete eligible result: initialize the one-time publication window, apply the legal
    // owner/private obstruction once, then reserve the first attempt in the same transaction.
    const held = await closeWithWindow(tx, locked, kind, reason, nowMs);
    return reservePublication(tx, held);
  }

  /** Like closeWith but keeps the row due and sets pub_until (once) in the same CAS. */
  async function closeWithWindow(
    tx: Tx,
    locked: LockedExecution,
    kind: 'held' | 'uncertain',
    reason: Reason,
    nowMs: number,
  ): Promise<LockedExecution> {
    const { row, binding } = locked;
    const window = {
      pubUntil: new Date(nowMs + PUB_WINDOW_MS),
      dueAt: new Date(nowMs),
    };
    if (LIVE_PHASES.has(row.phase)) {
      if (binding.phase === 'running') {
        await authority.mark(tx, binding, {
          scope: binding.scope,
          captureSha: row.captureSha as Sha256,
          kind,
          reason,
        });
      }
      const next = await casExecution(
        tx,
        locked,
        { phase: row.phase as ExecutionPhase, isNull: ['pubUntil'] },
        { phase: kind, reason, ...window },
      );
      // Owner phase changed with the mark; re-read it for the permitted-state check.
      const after = await authority.lock(
        tx,
        row.operationId as LocalId,
        'publish',
      );
      if (after === null) throw new CustodyRefusal('missing');
      return Object.freeze({
        binding: after as Binding,
        row: next.row,
        nowMs: locked.nowMs,
      });
    }
    return casExecution(
      tx,
      locked,
      { phase: row.phase as ExecutionPhase, isNull: ['pubUntil'] },
      window,
    );
  }

  async function nextDue(): Promise<DueAction> {
    if (inFlight) return Object.freeze({ kind: 'idle' });
    inFlight = true;
    try {
      const monoStart = performance.now();
      // Locator: limit 1 by DB clock, order due_at,operation_id; no execution row lock.
      const found = await database.transaction(diagnosticPolicy, async (tx) =>
        q(tx)
          .select({
            operationId: storyExecution.operationId,
            version: storyExecution.version,
            pubUntil: storyExecution.pubUntil,
          })
          .from(storyExecution)
          .where(
            and(
              isNotNull(storyExecution.dueAt),
              lte(storyExecution.dueAt, sql`clock_timestamp()`),
            ),
          )
          .orderBy(asc(storyExecution.dueAt), asc(storyExecution.operationId))
          .limit(1),
      );
      const loc = found[0];
      if (loc === undefined) return Object.freeze({ kind: 'idle' });
      const decision = await database.transaction(
        storyExecutionPolicies.reconcile,
        (tx) =>
          decide(
            tx,
            loc.operationId as LocalId,
            loc.version,
            loc.pubUntil !== null,
            monoStart,
          ),
      );
      // Only after a confirmed COMMIT: issue snapshot / mint permit.
      switch (decision.kind) {
        case 'idle':
          return Object.freeze({ kind: 'idle' });
        case 'settled':
          return Object.freeze({ kind: 'settled' });
        case 'publish':
          return Object.freeze({
            kind: 'publish',
            result: decision.result,
            permit: publication.mintPermit(
              decision.operationId,
              decision.resultSha,
              decision.reservationId,
            ),
          });
        case 'observe': {
          const untilMs = ms(decision.row.observeUntil) as number;
          const elapsed = Math.max(0, performance.now() - decision.monoMs);
          const budgetMs = Math.floor(
            Math.min(RPC_BUDGET_MS, untilMs - decision.nowMs) - elapsed,
          );
          if (budgetMs <= 0) return Object.freeze({ kind: 'idle' });
          return Object.freeze({
            kind: 'observe',
            snapshot: snapshots.issue(snapshotOf(decision.row, decision.nowMs)),
            budgetMs,
          });
        }
      }
    } finally {
      inFlight = false;
    }
  }

  async function applyBoundObservation(
    observation: BoundObservation,
  ): Promise<'applied' | 'stale'> {
    if (
      typeof observation !== 'object' ||
      observation === null ||
      (observation.kind !== 'running' &&
        observation.kind !== 'terminal' &&
        observation.kind !== 'unavailable' &&
        observation.kind !== 'mismatch')
    ) {
      throw new CustodyRefusal('invalid-input');
    }
    const pre = snapshots.read(observation.snapshot);
    if (pre === null || pre.runId === null) {
      throw new CustodyRefusal('permit-invalid');
    }
    const kind = observation.kind;
    return database.transaction(
      storyExecutionPolicies.reconcile,
      async (tx): Promise<'applied' | 'stale'> => {
        const locked = await locks.lockExecution(
          tx,
          pre.scope.operationId,
          'observe',
        );
        const { row, nowMs } = locked;
        // Exact immutable scope/run identity; never overwrite published/rejected state.
        if (
          row.runId !== pre.runId ||
          row.missionId !== pre.scope.missionId ||
          row.phase === 'published' ||
          row.phase === 'rejected'
        ) {
          return 'stale';
        }
        const phase = row.phase as ExecutionPhase;
        if (kind === 'terminal') {
          // Sticky: exact bound identity sets it even if a newer ordinary phase applies.
          if (row.terminalSeenAt !== null) return 'stale';
          await casExecution(
            tx,
            locked,
            { phase, isNotNull: ['runId'] },
            {
              terminalSeenAt: new Date(nowMs),
              ...(row.pubUntil === null && row.dueAt !== null
                ? { dueAt: new Date(nowMs) }
                : {}),
            },
          );
          return 'applied';
        }
        if (kind === 'mismatch') {
          // Contradictory native identity: hold, close permanently, never replace the Run.
          await closeWith(deps, tx, locked, 'held', 'native-mismatch');
          return 'applied';
        }
        // running/unavailable: only against the exact reserved snapshot; never clears terminal.
        if (
          row.version !== pre.version ||
          row.terminalSeenAt !== null ||
          row.dueAt === null
        ) {
          return 'stale';
        }
        return 'applied';
      },
    );
  }

  async function finishPublication(
    result: ResultRef,
    permit: PublicationPermit,
    outcome: 'confirmed-rollback' | 'refused' | 'unknown',
  ): Promise<void> {
    if (
      typeof result !== 'object' ||
      result === null ||
      typeof permit !== 'object' ||
      permit === null ||
      !isLocalId(result.operationId) ||
      !isSha256(result.resultSha) ||
      permit.operationId !== result.operationId ||
      permit.resultSha !== result.resultSha ||
      (outcome !== 'confirmed-rollback' &&
        outcome !== 'refused' &&
        outcome !== 'unknown')
    ) {
      throw new CustodyRefusal('invalid-input');
    }
    await database.transaction(
      storyExecutionPolicies.reconcile,
      async (tx): Promise<void> => {
        const locked = await locks.lockExecution(
          tx,
          result.operationId,
          'publish',
        );
        const { row, binding, nowMs } = locked;
        // Published is absorbing; a newer token or other result is never changed here.
        if (
          row.phase === 'published' ||
          row.pubReservationId !== permit.reservationId ||
          row.pubUntil === null
        ) {
          return;
        }
        const d = await savedDelivery(tx, row.operationId);
        if (d === null || d.resultSha !== result.resultSha) return;
        // Unknown commit/unreadable receipt: retain the durable due; nothing is restored.
        if (outcome === 'unknown') return;
        const holdKind = row.phase === 'uncertain' ? 'uncertain' : 'held';
        if (!binding.active) {
          await closeWith(deps, tx, locked, holdKind, 'authority-revoked');
          return;
        }
        if (
          row.pubCount >= MAX_PUBLICATIONS ||
          nowMs >= row.pubUntil.getTime()
        ) {
          await closeWith(deps, tx, locked, holdKind, 'deadline');
        }
        // else: retain due for the remaining count/window (set at reservation).
      },
    );
  }

  const recovery = {
    nextDue,
    applyBoundObservation,
    finishPublication,
    publish: (result: ResultRef, permit: PublicationPermit | null) =>
      publication.publish(result, publication.recovery, permit),
    readReceipt: (result: ResultRef) =>
      publication.readReceipt(result, publication.recovery),
  } satisfies Recovery;
  return Object.freeze(recovery);
}

export interface Activities {
  gate(ref: OpRef): Promise<OpRef>;
  prepare(ref: OpRef): Promise<PreparedRef>;
  read(prepared: PreparedRef): Promise<PresentedRef>;
  stage(prepared: PreparedRef, readRef: PresentedRef): Promise<PresentedRef>;
  freezeTerminal(
    prepared: PreparedRef,
    presented: readonly PresentedRef[],
    status: Parameters<ReturnType<typeof createDelivery>['freezeTerminal']>[2],
  ): ReturnType<ReturnType<typeof createDelivery>['freezeTerminal']>;
  buildBody: ReturnType<typeof createDelivery>['buildBody'] extends (
    d: infer D,
    o: NativeOrigin,
  ) => infer R
    ? (delivery: D) => R
    : never;
  seal: ReturnType<typeof createDelivery>['seal'] extends (
    b: infer B,
    o: NativeOrigin,
  ) => infer R
    ? (body: B) => R
    : never;
  saveResult: ReturnType<typeof createDelivery>['saveResult'] extends (
    s: infer S,
    o: NativeOrigin,
  ) => infer R
    ? (seal: S) => R
    : never;
  publish(result: ResultRef): Promise<PublicationReceipt>;
}

export type ExecutionCustodyDeps = Readonly<{
  database: Database;
  authority: FixtureAuthorityPort;
  route: HostRoute;
  readActivityOrigin: () => NativeOrigin;
}>;

/**
 * Trusted composition factory: one lock set and one SnapshotBook shared by initialization,
 * dispatch and recovery; three separate Node closures. The native origin is read synchronously
 * from the trusted supplier before each native command, never from request data.
 */
export function createExecutionCustody(deps: ExecutionCustodyDeps) {
  const { database, authority, route, readActivityOrigin } = deps;
  const locks = createLocks({ authority, route });
  const snapshots = createSnapshotBook();
  const initialization = createInitialization({
    database,
    authority,
    route,
    locks,
    snapshots,
  });
  const managedOutbox = createManagedOutbox(database, FIXTURE_TOPIC, {
    claim: storyExecutionPolicies.claim,
    ack: storyExecutionPolicies.ack,
  });
  const dispatch = createDispatch({
    database,
    authority,
    locks,
    snapshots,
    initialization,
    managedOutbox,
  });
  const invocations = createInvocations({ database, authority, locks });
  const delivery = createDelivery({ database, authority, locks });
  const publication = createPublication({ database, authority, locks });
  const origin = (): NativeOrigin => readActivityOrigin();

  const activities: Activities = Object.freeze({
    gate: (ref: OpRef) => gate({ database, locks }, ref, origin()),
    prepare: (ref: OpRef) => invocations.prepare(ref, origin()),
    async read(prepared: PreparedRef) {
      const o = origin();
      await invocations.reserve(prepared, 1, o, null);
      await invocations.settle(prepared, 1, o, null);
      return invocations.present(prepared, 1, o);
    },
    async stage(prepared: PreparedRef, readRef: PresentedRef) {
      const o = origin();
      await invocations.reserve(prepared, 2, o, readRef);
      await invocations.settle(prepared, 2, o, readRef);
      return invocations.present(prepared, 2, o);
    },
    freezeTerminal: (
      prepared: PreparedRef,
      presented: readonly PresentedRef[],
      status: Parameters<typeof delivery.freezeTerminal>[2],
    ) => delivery.freezeTerminal(prepared, presented, status, origin()),
    buildBody: (d: Parameters<typeof delivery.buildBody>[0]) =>
      delivery.buildBody(d, origin()),
    seal: (b: Parameters<typeof delivery.seal>[0]) =>
      delivery.seal(b, origin()),
    saveResult: (s: Parameters<typeof delivery.saveResult>[0]) =>
      delivery.saveResult(s, origin()),
    publish: (result: ResultRef) =>
      publication.publish(result, publication.native(origin()), null),
  }) as Activities;

  const recovery = createRecovery({
    database,
    authority,
    locks,
    snapshots,
    publication,
  });
  return Object.freeze({ dispatch, activities, recovery });
}
