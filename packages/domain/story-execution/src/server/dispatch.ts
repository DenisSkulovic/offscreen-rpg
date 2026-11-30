/**
 * Dispatch composition (CONSTRUCTION 3.1; SCHEMA section 3 step 3; RECOVERY start reservation).
 * T01: once-only process-local start permits. T02: recordObservation (sticky positive, exact
 * negative minting, permanent park) and parkExpired. T03: exact bind inside recordObservation
 * (verified running Run, owner running mark and custody CAS in one tx), claim/initialize/
 * snapshot/handoff/acknowledge/defer composition. The first gate lives in gate.ts.
 *
 * createDispatch owns the private Negative registry and the permit closure. A permit exists only
 * after a managed reservation transaction is confirmed committed; an unknown COMMIT throws and
 * yields no capability. No SQL lock spans the native send.
 */
import { randomUUID } from 'node:crypto';
import type { Database } from '@offscreen/db';
import type {
  createManagedOutbox,
  ManagedNotice,
} from '@offscreen/outbox/managed-relay';
import { isLocalId, isNativeRunId } from '../contracts/identity.js';
import type { LocalId, NativeRunId, Sha256 } from '../contracts/identity.js';
import type { NativeRouteTuple } from '../contracts/tuples.js';
import { FIXTURE_QUEUE, FIXTURE_WORKFLOW_TYPE } from '../contracts/identity.js';
import type { FixtureAuthorityPort, Reason } from './authority.js';
import type {
  Dispatch,
  DispatchSnapshot,
  ExecutionPhase,
  Negative,
  Observation,
  Observed,
  Reservation,
  SendOutcome,
  SnapshotBook,
  StartPermit,
} from './dispatch-types.js';
import { CustodyRefusal } from './errors.js';
import type { Initialization } from './initialize.js';
import { FIXTURE_TOPIC } from './initialize.js';
import { casExecution } from './lock.js';
import type { ExecutionRow, LockedExecution, Locks } from './lock.js';
import { storyExecutionPolicies } from './policy.js';

export type ManagedOutbox = ReturnType<typeof createManagedOutbox>;

export type DispatchDeps = Readonly<{
  database: Pick<Database, 'transaction'>;
  authority: FixtureAuthorityPort;
  locks: Locks;
  snapshots: SnapshotBook;
  initialization: Initialization;
  managedOutbox: Pick<
    ManagedOutbox,
    'current' | 'claim' | 'acknowledge' | 'defer'
  >;
}>;

const MAX_STARTS = 3;
const RPC_DEADLINE_MS = 5_000;
/** Post-bind execution and observation horizon from bound_at (SCHEMA constraints). */
const EXECUTE_MS = 600_000;
/** First reconciler observation due 5s after binding (RECOVERY cadence 5s/10s/20s). */
const FIRST_OBSERVE_MS = 5_000;
/** Backoff from the prior reservation: after first 10s, after second 20s, none after third. */
const BACKOFF_MS: Readonly<Record<number, number>> = { 1: 10_000, 2: 20_000 };

function ms(d: Date | null): number | null {
  return d === null ? null : d.getTime();
}

/** Snapshot of a row already validated by locks.lockExecution/casExecution (same locked tx). */
function rowSnapshot(row: ExecutionRow, dbNowMs: number): DispatchSnapshot {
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

function validNotice(notice: ManagedNotice, operationId: LocalId): void {
  if (
    typeof notice !== 'object' ||
    notice === null ||
    notice.topic !== FIXTURE_TOPIC ||
    !isLocalId(notice.id) ||
    notice.id !== operationId ||
    notice.operationId !== operationId ||
    typeof notice.leaseId !== 'string' ||
    notice.leaseId.length === 0 ||
    !(notice.expiresAt instanceof Date) ||
    Number.isNaN(notice.expiresAt.getTime())
  ) {
    throw new CustodyRefusal('invalid-input');
  }
}

/** Private Negative registry: a Negative is only an object minted here, consumable once. */
function createNegatives() {
  const issued = new WeakMap<object, DispatchSnapshot>();
  return {
    /** Only recordObservation mints, after a confirmed exact discover-absent decision. */
    mint(snapshot: DispatchSnapshot): Negative {
      const negative: Negative = Object.freeze({ snapshot });
      issued.set(negative, snapshot);
      return negative;
    },
    /** Remove and return the minted snapshot; null for foreign, copied or already-used. */
    take(negative: Negative): DispatchSnapshot | null {
      if (typeof negative !== 'object' || negative === null) return null;
      const s = issued.get(negative);
      if (s === undefined) return null;
      issued.delete(negative);
      return s;
    },
  };
}

type ObsDecision =
  | {
      kind: 'negative' | 'verify' | 'wait' | 'bound';
      row: ExecutionRow;
      nowMs: number;
    }
  | { kind: 'park'; row: ExecutionRow; nowMs: number; reason: Reason }
  | { kind: 'stale' };

/**
 * Permanent park reason once the row can no longer start or bind, else null (keep waiting).
 * Revoked authority parks earlier; otherwise only at the bind deadline (an in-flight final
 * start is never parked prematurely, RECOVERY 2 step 5).
 */
function expiryReason(locked: LockedExecution): Reason | null {
  const { binding, row, nowMs } = locked;
  if (!binding.active) return 'authority-revoked';
  if (nowMs < row.bindUntil.getTime()) return null;
  if (row.positiveSeen) return 'observation-unavailable';
  if (row.startCount >= MAX_STARTS || nowMs >= row.startUntil.getTime()) {
    return 'start-exhausted';
  }
  return 'deadline';
}

/**
 * Permanent park of an unbound dispatching row with sticky extras, one tx: legal owner mark
 * (admitted only; held/uncertain/published/rejected dispositions are never re-marked), then CAS.
 * nextStartAt is untouched (SCHEMA constraint ties it to the count, not to the phase).
 */
async function parkLocked(
  deps: Pick<DispatchDeps, 'authority'>,
  tx: Parameters<typeof casExecution>[0],
  locked: LockedExecution,
  reason: Reason,
  sticky: { positiveSeen?: true; candidateRunId?: string | null },
): Promise<ObsDecision> {
  const { binding, row } = locked;
  if (binding.phase === 'admitted') {
    await deps.authority.mark(tx, binding, {
      kind: 'parked',
      reason,
      scope: binding.scope,
      captureSha: row.captureSha as Sha256,
    });
  }
  const next = await casExecution(
    tx,
    locked,
    { phase: 'dispatching', isNull: ['runId'] },
    {
      phase: 'parked',
      reason,
      dueAt: null,
      ...(sticky.positiveSeen ? { positiveSeen: true } : {}),
      ...(sticky.candidateRunId != null
        ? { candidateRunId: sticky.candidateRunId }
        : {}),
    },
  );
  return { kind: 'park', row: next.row, nowMs: locked.nowMs, reason };
}

type Decision =
  | { kind: 'reserved'; row: ExecutionRow; nowMs: number }
  | { kind: 'wait'; row: ExecutionRow; nowMs: number }
  | { kind: 'stale' };

function validObservation(o: Observation): void {
  const bad = () => new CustodyRefusal('invalid-input');
  if (typeof o !== 'object' || o === null) throw bad();
  const e = o.evidence as unknown as Record<string, unknown> | null;
  if (typeof e !== 'object' || e === null) throw bad();
  const nativeOrNull = (v: unknown) => v === null || isNativeRunId(v);
  if (o.kind === 'discover' || o.kind === 'start') {
    if (e.kind === 'absent' || e.kind === 'unavailable') return;
    if (e.kind === 'positive' && nativeOrNull(e.candidateRunId)) return;
    throw bad();
  }
  if (o.kind === 'verify') {
    if (e.kind === 'unavailable') return;
    if (e.kind === 'mismatch' && nativeOrNull(e.candidateRunId)) return;
    if (
      (e.kind === 'running' || e.kind === 'terminal') &&
      isNativeRunId(e.runId)
    )
      return;
  }
  throw bad();
}

export function createDispatch(deps: DispatchDeps) {
  const { database, locks, snapshots, managedOutbox } = deps;
  const negatives = createNegatives();

  async function reserveStart(
    negative: Negative,
    notice: ManagedNotice,
  ): Promise<Reservation> {
    // Single use: foreign, copied, mutated or already-used negatives cannot reserve.
    const minted = negatives.take(negative);
    if (minted === null || negative.snapshot !== minted) {
      throw new CustodyRefusal('permit-invalid');
    }
    const pre = snapshots.read(minted);
    if (pre === null) throw new CustodyRefusal('permit-invalid');
    const operationId = pre.scope.operationId;
    validNotice(notice, operationId);
    if (
      pre.phase !== 'dispatching' ||
      pre.runId !== null ||
      pre.positiveSeen ||
      pre.candidateRunId !== null
    ) {
      return { kind: 'stale' };
    }

    // Conservative local monotonic origin, before any check that bounds the send.
    const originMono = performance.now();

    // Current lease, separate managed read immediately before the locked CAS.
    if (!(await managedOutbox.current(notice))) return { kind: 'stale' };

    const decision: Decision = await database.transaction(
      storyExecutionPolicies['reserve-start'],
      async (tx): Promise<Decision> => {
        const locked = await locks.lockExecution(
          tx,
          operationId,
          'reserve-start',
        );
        const { binding, row, nowMs } = locked;
        // Exact pre-observation snapshot must still be current (a stale negative never starts).
        if (
          row.version !== pre.version ||
          row.startCount !== pre.count ||
          row.reservationId !== pre.reservationId ||
          ms(row.reservedAt) !== pre.reservedAtMs ||
          row.phase !== 'dispatching' ||
          row.runId !== null ||
          row.positiveSeen ||
          row.candidateRunId !== null ||
          row.captureSha !== pre.captureSha
        ) {
          return { kind: 'stale' };
        }
        if (!binding.active || binding.phase !== 'admitted') {
          return { kind: 'stale' };
        }
        if (
          row.startCount >= MAX_STARTS ||
          nowMs >= row.startUntil.getTime() ||
          (row.nextStartAt !== null && nowMs < row.nextStartAt.getTime())
        ) {
          return { kind: 'wait', row, nowMs };
        }
        const count = row.startCount + 1;
        const backoff = BACKOFF_MS[count];
        const next = await casExecution(
          tx,
          locked,
          {
            phase: 'dispatching',
            isNull: ['runId', 'candidateRunId'],
          },
          {
            startCount: count,
            reservationId: randomUUID(),
            reservedAt: new Date(nowMs),
            nextStartAt:
              backoff === undefined ? null : new Date(nowMs + backoff),
          },
        );
        return { kind: 'reserved', row: next.row, nowMs };
      },
    );
    // Reaching here means COMMIT is confirmed; an unknown commit threw above (no capability).
    if (decision.kind === 'stale') return { kind: 'stale' };
    const issued = snapshots.issue(rowSnapshot(decision.row, decision.nowMs));
    if (decision.kind === 'wait') return { kind: 'wait', snapshot: issued };

    const leaseUntilMs = notice.expiresAt.getTime();
    let spent = false;
    const permit: StartPermit = Object.freeze({
      snapshot: issued,
      async consume(
        send: (s: DispatchSnapshot, budgetMs: number) => Promise<Observation>,
      ): Promise<SendOutcome> {
        // Spent on first call regardless of outcome: never revived.
        if (spent) throw new CustodyRefusal('permit-invalid');
        spent = true;
        const elapsed = performance.now() - originMono;
        const budget = Math.floor(
          Math.min(
            RPC_DEADLINE_MS,
            issued.startUntilMs - decision.nowMs - elapsed,
            leaseUntilMs - decision.nowMs - elapsed,
          ),
        );
        if (!(budget > 0)) return { kind: 'not-sent' };
        snapshots.markSend(issued);
        const observation = await send(issued, budget);
        if (
          typeof observation !== 'object' ||
          observation === null ||
          observation.snapshot !== issued
        ) {
          throw new CustodyRefusal('permit-invalid');
        }
        return { kind: 'observed', observation };
      },
    });
    return { kind: 'reserved', permit };
  }

  /** Lock the exact row for a hint; returns a terminal decision when nothing can change. */
  async function lockForObservation(
    tx: Parameters<typeof casExecution>[0],
    pre: DispatchSnapshot,
    replay: NativeRunId | null = null,
  ): Promise<{ locked: LockedExecution } | { done: ObsDecision }> {
    const locked = await locks.lockExecution(
      tx,
      pre.scope.operationId,
      'observe',
    );
    const { row, nowMs } = locked;
    // Exact immutable descriptor correspondence with the carried snapshot.
    if (
      row.captureSha !== pre.captureSha ||
      row.startSha !== pre.start.sha256 ||
      row.workflowId !== pre.route[2]
    ) {
      throw new CustodyRefusal('provenance');
    }
    // Bound row is never overwritten by an observation; contradiction holds are reconcile's.
    if (row.runId !== null) {
      // Same exact running Run after a lost ACK/commit reconciles read-only from the committed
      // row (durable reservation and sticky candidate, not process memory); anything else is
      // stale and never overwrites.
      if (
        replay !== null &&
        replay === row.runId &&
        row.startCount >= 1 &&
        row.startCount <= 3 &&
        row.reservationId !== null &&
        row.reservedAt !== null &&
        row.positiveSeen &&
        row.candidateRunId === row.runId &&
        row.boundAt !== null
      ) {
        return { done: { kind: 'bound', row, nowMs } };
      }
      return { done: { kind: 'stale' } };
    }
    // Permanent park is unchanged: no reason or custody rewrite, only the existing handoff.
    if (row.phase === 'parked' && row.reason !== null) {
      return {
        done: { kind: 'park', row, nowMs, reason: row.reason as Reason },
      };
    }
    if (row.phase !== 'dispatching') return { done: { kind: 'stale' } };
    return { locked };
  }

  function finish(decision: ObsDecision): Observed {
    if (decision.kind === 'stale') return { kind: 'stale' };
    const issued = snapshots.issue(rowSnapshot(decision.row, decision.nowMs));
    switch (decision.kind) {
      case 'negative':
        return { kind: 'negative', negative: negatives.mint(issued) };
      case 'verify':
        return { kind: 'verify', snapshot: issued };
      case 'wait':
        return { kind: 'wait', snapshot: issued };
      case 'bound':
        if (decision.row.runId === null) return { kind: 'stale' };
        return {
          kind: 'handoff',
          snapshot: issued,
          handoff: { kind: 'bound', runId: decision.row.runId as NativeRunId },
        };
      case 'park':
        return {
          kind: 'handoff',
          snapshot: issued,
          handoff: { kind: 'parked', reason: decision.reason },
        };
    }
  }

  async function recordObservation(
    observation: Observation,
  ): Promise<Observed> {
    validObservation(observation);
    const pre = snapshots.read(observation.snapshot);
    if (pre === null) throw new CustodyRefusal('permit-invalid');
    // A start-kind observation exists only for a consumed permit snapshot.
    if (
      observation.kind === 'start' &&
      !(pre.count >= 1 && snapshots.isSend(observation.snapshot))
    ) {
      throw new CustodyRefusal('permit-invalid');
    }

    // No RPC and no unknown-commit recovery here: a thrown commit yields no capability.
    const decision = await database.transaction(
      storyExecutionPolicies.observe,
      async (tx): Promise<ObsDecision> => {
        const got = await lockForObservation(
          tx,
          pre,
          observation.kind === 'verify' &&
            observation.evidence.kind === 'running'
            ? observation.evidence.runId
            : null,
        );
        if ('done' in got) return got.done;
        const { locked } = got;
        const { row, nowMs, binding } = locked;
        const casPhase = { phase: 'dispatching', isNull: ['runId'] } as const;
        const parkWith = (
          reason: Reason,
          sticky: Parameters<typeof parkLocked>[4] = {},
        ) => parkLocked(deps, tx, locked, reason, sticky);

        if (observation.kind !== 'verify') {
          const ev = observation.evidence;
          if (ev.kind === 'positive') {
            // Sticky positive first. Zero snapshot or zero current row parks unbound
            // `unreserved-native` even when a reservation raced in; never bindable.
            const cand = ev.candidateRunId;
            if (pre.count === 0 || row.startCount === 0) {
              return parkWith('unreserved-native', {
                positiveSeen: true,
                candidateRunId: cand,
              });
            }
            if (
              row.candidateRunId !== null &&
              cand !== null &&
              cand !== row.candidateRunId
            ) {
              return parkWith('native-mismatch', { positiveSeen: true });
            }
            const candidate = row.candidateRunId ?? cand;
            const expiry = expiryReason(locked);
            if (expiry !== null) {
              return parkWith(expiry, {
                positiveSeen: true,
                candidateRunId: candidate,
              });
            }
            const next = await casExecution(tx, locked, casPhase, {
              positiveSeen: true,
              ...(candidate !== null ? { candidateRunId: candidate } : {}),
            });
            // Duplicate with unknown candidate: sticky, future discovery only, never a start.
            return {
              kind: candidate !== null ? 'verify' : 'wait',
              row: next.row,
              nowMs,
            };
          }
          const expiry = expiryReason(locked);
          if (expiry !== null) return parkWith(expiry);
          if (ev.kind === 'unavailable') return { kind: 'wait', row, nowMs };
          // Absent. A start response can never mint a Negative.
          if (observation.kind === 'start') return { kind: 'wait', row, nowMs };
          // Absent never clears a sticky positive.
          if (row.positiveSeen) {
            return {
              kind: row.candidateRunId !== null ? 'verify' : 'wait',
              row,
              nowMs,
            };
          }
          if (
            row.version !== pre.version ||
            row.startCount !== pre.count ||
            row.reservationId !== pre.reservationId ||
            ms(row.reservedAt) !== pre.reservedAtMs ||
            row.candidateRunId !== null ||
            binding.phase !== 'admitted'
          ) {
            return { kind: 'stale' };
          }
          return { kind: 'negative', row, nowMs };
        }

        // verify: only from an issued snapshot already positive with a candidate.
        const expiry = expiryReason(locked);
        if (expiry !== null) return parkWith(expiry);
        if (
          !pre.positiveSeen ||
          pre.candidateRunId === null ||
          !row.positiveSeen ||
          row.candidateRunId !== pre.candidateRunId
        ) {
          return { kind: 'stale' };
        }
        const ev = observation.evidence;
        if (ev.kind === 'unavailable') return { kind: 'wait', row, nowMs };
        if (ev.kind === 'mismatch') return parkWith('native-mismatch');
        if (ev.runId !== row.candidateRunId) return parkWith('native-mismatch');
        if (ev.kind === 'terminal') return parkWith('native-terminal');
        // Running: exact reserved current snapshot and live owner required before any bind.
        if (
          row.startCount < 1 ||
          row.startCount > MAX_STARTS ||
          row.reservationId === null ||
          row.reservedAt === null ||
          row.version !== pre.version ||
          row.startCount !== pre.count ||
          row.reservationId !== pre.reservationId ||
          ms(row.reservedAt) !== pre.reservedAtMs ||
          binding.phase !== 'admitted'
        ) {
          return { kind: 'stale' };
        }
        // Bind: owner running mark and custody CAS null -> exact Run in one tx. A failed CAS
        // throws and rolls the owner mark back with it.
        await deps.authority.mark(tx, binding, {
          kind: 'bound',
          runId: ev.runId,
          scope: binding.scope,
          captureSha: row.captureSha as Sha256,
        });
        const bound = await casExecution(tx, locked, casPhase, {
          phase: 'executing',
          runId: ev.runId,
          boundAt: new Date(nowMs),
          executeUntil: new Date(nowMs + EXECUTE_MS),
          observeUntil: new Date(nowMs + EXECUTE_MS),
          dueAt: new Date(nowMs + FIRST_OBSERVE_MS),
        });
        return { kind: 'bound', row: bound.row, nowMs };
      },
    );
    return finish(decision);
  }

  async function parkExpired(snapshot: DispatchSnapshot): Promise<Observed> {
    const pre = snapshots.read(snapshot);
    if (pre === null) throw new CustodyRefusal('permit-invalid');
    const decision = await database.transaction(
      storyExecutionPolicies.observe,
      async (tx): Promise<ObsDecision> => {
        const got = await lockForObservation(tx, pre);
        if ('done' in got) return got.done;
        const { locked } = got;
        const reason = expiryReason(locked);
        if (reason === null) {
          return { kind: 'wait', row: locked.row, nowMs: locked.nowMs };
        }
        return parkLocked(deps, tx, locked, reason, {});
      },
    );
    return finish(decision);
  }

  function noticeOperation(notice: ManagedNotice): LocalId {
    if (typeof notice !== 'object' || notice === null) {
      throw new CustodyRefusal('invalid-input');
    }
    const id = notice.operationId;
    if (!isLocalId(id)) throw new CustodyRefusal('invalid-input');
    validNotice(notice, id);
    return id;
  }

  async function acknowledge(
    snapshot: DispatchSnapshot,
    notice: ManagedNotice,
  ): Promise<'acknowledged' | 'stale' | 'not-handed-off'> {
    const hint = snapshots.read(snapshot);
    if (hint === null) throw new CustodyRefusal('permit-invalid');
    validNotice(notice, hint.scope.operationId);
    // Fresh committed bound/parked handoff first (never from the stale hint), then a separate
    // conditional ACK of the exact original notice and current lease.
    const handed = await deps.initialization.handoff(snapshot);
    if (handed === null) return 'not-handed-off';
    return managedOutbox.acknowledge(notice);
  }

  async function defer(
    notice: ManagedNotice,
    delayMs: number,
  ): Promise<'deferred' | 'stale'> {
    noticeOperation(notice);
    if (!Number.isInteger(delayMs) || delayMs < 0) {
      throw new CustodyRefusal('invalid-input');
    }
    return managedOutbox.defer(notice, delayMs);
  }

  const dispatch = {
    claim: () => managedOutbox.claim(),
    initialize: (notice: ManagedNotice) =>
      deps.initialization.initialize(notice),
    snapshot: (operationId: LocalId) =>
      deps.initialization.snapshot(operationId),
    handoff: (snapshot: DispatchSnapshot) =>
      deps.initialization.handoff(snapshot),
    acknowledge,
    defer,
    reserveStart,
    recordObservation,
    parkExpired,
  } satisfies Dispatch;
  return Object.freeze(dispatch);
}
