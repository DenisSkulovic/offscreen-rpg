/**
 * Initialization, exact row snapshot and handoff (CONSTRUCTION 3.1; SCHEMA section 3 step 2;
 * CONTRACT section 3). Server-private composition input for D6-E1-08; not exported from the
 * package index. Every database decision runs in one managed transaction; a snapshot is issued
 * through the shared book only after that transaction is confirmed committed. An unknown
 * COMMIT therefore never yields a snapshot, and no read here is ever negative evidence: a
 * current-row snapshot proves nothing about native absence and mints no Negative or permit.
 */
import { sql } from 'drizzle-orm';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import type { Database } from '@offscreen/db';
import type { ManagedNotice } from '@offscreen/outbox/managed-relay';
import { eq } from 'drizzle-orm';
import { storyExecution } from '../persistence/execution.js';
import {
  FIXTURE_QUEUE,
  FIXTURE_WORKFLOW_TYPE,
  isLocalId,
  workflowIdForMission,
} from '../contracts/identity.js';
import type { LocalId, NativeRunId, Sha256 } from '../contracts/identity.js';
import { START_TAG, parseCapture, parseStart } from '../contracts/tuples.js';
import type { NativeRouteTuple } from '../contracts/tuples.js';
import { CodecError, decodeExact, encodeExact } from './codec.js';
import type { ExactBytes } from './codec.js';
import type {
  Binding,
  FixtureAuthorityPort,
  Reason,
  Scope,
  Tx,
} from './authority.js';
import type {
  DispatchSnapshot,
  ExecutionPhase,
  Handoff,
  HostRoute,
  SnapshotBook,
} from './dispatch-types.js';
import { CustodyRefusal } from './errors.js';
import { casExecution } from './lock.js';
import type { ExecutionRow, Locks } from './lock.js';
import { diagnosticPolicy, storyExecutionPolicies } from './policy.js';

/** Fixed outbox topic of the fixture relay. */
export const FIXTURE_TOPIC = 'story-execution.fixture.v1';

const START_UNTIL_MS = 90_000;
const BIND_UNTIL_MS = 120_000;

export type InitializationDeps = Readonly<{
  database: Pick<Database, 'transaction'>;
  authority: FixtureAuthorityPort;
  route: HostRoute;
  locks: Locks;
  snapshots: SnapshotBook;
}>;

export type Initialization = Readonly<{
  /** Exact notice -> issued detached snapshot (after confirmed commit only). */
  initialize(notice: ManagedNotice): Promise<DispatchSnapshot>;
  /** null only when no row exists; malformed/foreign rows refuse (never a hint of absence). */
  snapshot(operationId: LocalId): Promise<DispatchSnapshot | null>;
  /** bound/parked only from fresh locked committed state; null when unbound or not retained. */
  handoff(snapshot: DispatchSnapshot): Promise<Handoff | null>;
}>;

type Q = NodePgDatabase<Record<string, never>>;
const q = (tx: Tx): Q => tx as unknown as Q;

function ms(d: Date | null): number | null {
  return d === null ? null : d.getTime();
}

async function readDbNowMs(tx: Tx): Promise<number> {
  const res = (await q(tx).execute(
    sql`select floor(extract(epoch from clock_timestamp()) * 1000)::text as ms`,
  )) as unknown as { rows: ReadonlyArray<{ ms: unknown }> };
  const raw = res.rows[0]?.ms;
  const n = typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isSafeInteger(n)) throw new CustodyRefusal('stale');
  return n;
}

function decodeStored<T>(
  bytes: Uint8Array,
  sha256: string,
  parse: (v: unknown) => T | null,
): T {
  try {
    return decodeExact({ bytes, sha256: sha256 as Sha256 }, parse);
  } catch (e) {
    if (e instanceof CodecError) throw new CustodyRefusal('conflict');
    throw e;
  }
}

function validNotice(notice: ManagedNotice): LocalId {
  if (
    typeof notice !== 'object' ||
    notice === null ||
    notice.topic !== FIXTURE_TOPIC ||
    !isLocalId(notice.id) ||
    notice.operationId !== notice.id ||
    typeof notice.leaseId !== 'string' ||
    notice.leaseId.length === 0 ||
    !(notice.expiresAt instanceof Date) ||
    Number.isNaN(notice.expiresAt.getTime())
  ) {
    throw new CustodyRefusal('invalid-input');
  }
  return notice.id;
}

/**
 * Exact immutable row validation against the trusted host route and its own capture/start
 * bytes. Any mismatch is a safe conflict (poison: caller must not ACK).
 */
function validateRow(row: ExecutionRow, route: HostRoute): Scope {
  const capture = decodeStored(row.capture, row.captureSha, parseCapture);
  const cs = capture[1];
  if (
    cs[0] !== row.ownerId ||
    cs[1] !== row.campaignId ||
    cs[2] !== row.operationId ||
    cs[3] !== row.missionId ||
    cs[4] !== row.sceneId
  ) {
    throw new CustodyRefusal('conflict');
  }
  if (
    row.namespaceId !== route.namespaceId ||
    row.namespaceName !== route.namespaceName ||
    row.bundleSha !== route.bundleSha ||
    row.workflowId !== workflowIdForMission(cs[3]) ||
    row.workflowType !== FIXTURE_WORKFLOW_TYPE ||
    row.queue !== FIXTURE_QUEUE
  ) {
    throw new CustodyRefusal('conflict');
  }
  const start = decodeStored(row.startBytes, row.startSha, parseStart);
  if (
    start[1] !== row.operationId ||
    start[2] !== row.missionId ||
    start[3] !== row.captureSha ||
    start[4] !== row.bundleSha
  ) {
    throw new CustodyRefusal('conflict');
  }
  return Object.freeze({
    ownerId: cs[0],
    campaignId: cs[1],
    operationId: cs[2],
    missionId: cs[3],
    reservedSceneId: cs[4],
  });
}

function toSnapshot(
  row: ExecutionRow,
  route: HostRoute,
  dbNowMs: number,
): DispatchSnapshot {
  const scope = validateRow(row, route);
  const tuple: NativeRouteTuple = [
    row.namespaceId as NativeRouteTuple[0],
    row.namespaceName,
    row.workflowId,
    FIXTURE_WORKFLOW_TYPE,
    FIXTURE_QUEUE,
    row.bundleSha as Sha256,
  ];
  return {
    scope,
    captureSha: row.captureSha as Sha256,
    route: tuple,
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

function sameBytes(a: ExactBytes, b: ExactBytes): boolean {
  if (a.sha256 !== b.sha256 || a.bytes.length !== b.bytes.length) return false;
  for (let i = 0; i < a.bytes.length; i += 1) {
    if (a.bytes[i] !== b.bytes[i]) return false;
  }
  return true;
}

function sameScope(a: Scope, b: Scope): boolean {
  return (
    a.ownerId === b.ownerId &&
    a.campaignId === b.campaignId &&
    a.operationId === b.operationId &&
    a.missionId === b.missionId &&
    a.reservedSceneId === b.reservedSceneId
  );
}

function bindingMatchesNotice(binding: Binding, operationId: LocalId): void {
  if (
    binding.scope.operationId !== operationId ||
    !isLocalId(binding.scope.missionId)
  ) {
    throw new CustodyRefusal('provenance');
  }
}

export function createInitialization(deps: InitializationDeps): Initialization {
  const { database, authority, route, locks, snapshots } = deps;

  async function initialize(notice: ManagedNotice): Promise<DispatchSnapshot> {
    const operationId = validNotice(notice);
    const built = await database.transaction(
      storyExecutionPolicies.init,
      async (tx) => {
        // Owner -> campaign -> operation through the actual authority; null is unknown/corrupt.
        const binding = await authority.lock(tx, operationId, 'initialize');
        if (binding === null) throw new CustodyRefusal('missing');
        bindingMatchesNotice(binding, operationId);

        const existing = await q(tx)
          .select({ operationId: storyExecution.operationId })
          .from(storyExecution)
          .where(eq(storyExecution.operationId, operationId))
          .for('update');
        if (existing.length === 0) {
          // Create once from the exact durable capture and trusted route; DB-clock horizons.
          const capture = decodeStored(
            binding.capture.bytes,
            binding.capture.sha256,
            parseCapture,
          );
          const cs = capture[1];
          if (
            !sameScope(binding.scope, {
              ownerId: cs[0],
              campaignId: cs[1],
              operationId: cs[2],
              missionId: cs[3],
              reservedSceneId: cs[4],
            })
          ) {
            throw new CustodyRefusal('provenance');
          }
          const start = encodeExact(
            [
              START_TAG,
              binding.scope.operationId,
              binding.scope.missionId,
              binding.capture.sha256,
              route.bundleSha,
            ],
            parseStart,
          );
          const createdMs = await readDbNowMs(tx);
          const inserted = await q(tx)
            .insert(storyExecution)
            .values({
              operationId: binding.scope.operationId,
              missionId: binding.scope.missionId,
              ownerId: binding.scope.ownerId,
              campaignId: binding.scope.campaignId,
              sceneId: binding.scope.reservedSceneId,
              capture: Uint8Array.from(binding.capture.bytes),
              captureSha: binding.capture.sha256,
              namespaceId: route.namespaceId,
              namespaceName: route.namespaceName,
              workflowId: workflowIdForMission(binding.scope.missionId),
              workflowType: FIXTURE_WORKFLOW_TYPE,
              queue: FIXTURE_QUEUE,
              bundleSha: route.bundleSha,
              startBytes: start.bytes,
              startSha: start.sha256,
              createdAt: new Date(createdMs),
              startUntil: new Date(createdMs + START_UNTIL_MS),
              bindUntil: new Date(createdMs + BIND_UNTIL_MS),
              phase: 'dispatching',
              version: 1,
            })
            .onConflictDoNothing()
            .returning({ operationId: storyExecution.operationId });
          // A unique collision on mission/scene/route belongs to another operation: refuse.
          if (inserted.length !== 1) throw new CustodyRefusal('conflict');
        }

        // Re-lock through the shared predicates: validates exact immutable scope, capture,
        // route and start bytes of the (new or retained) row against the current binding.
        let locked = await locks.lockExecution(tx, operationId, 'initialize');
        const { binding: current, row } = locked;

        // Known inactive owner with an unbound dispatching row: park permanently in this tx.
        if (
          !current.active &&
          row.runId === null &&
          row.phase === 'dispatching'
        ) {
          // Only an admitted owner takes the legal admitted->held mark; held/uncertain/
          // published/rejected dispositions are preserved unchanged (absorbing/no overwrite).
          if (current.phase === 'admitted') {
            await authority.mark(tx, current, {
              kind: 'parked',
              reason: 'authority-revoked',
              scope: current.scope,
              captureSha: row.captureSha as Sha256,
            });
          }
          locked = await casExecution(
            tx,
            locked,
            { phase: 'dispatching', isNull: ['runId'] },
            {
              phase: 'parked',
              reason: 'authority-revoked',
              dueAt: null,
              nextStartAt: null,
            },
          );
        }
        return { row: locked.row, nowMs: locked.nowMs };
      },
    );
    // Confirmed commit reached: only now may a snapshot capability be issued.
    return snapshots.issue(toSnapshot(built.row, route, built.nowMs));
  }

  async function snapshot(
    operationId: LocalId,
  ): Promise<DispatchSnapshot | null> {
    if (!isLocalId(operationId)) throw new CustodyRefusal('invalid-input');
    const built = await database.transaction(diagnosticPolicy, async (tx) => {
      const rows = await q(tx)
        .select()
        .from(storyExecution)
        .where(eq(storyExecution.operationId, operationId));
      if (rows.length === 0) return null;
      if (rows.length !== 1) throw new CustodyRefusal('conflict');
      return { row: rows[0] as ExecutionRow, nowMs: await readDbNowMs(tx) };
    });
    // Absent only; the issued snapshot is a hint, never evidence of native absence.
    return built === null
      ? null
      : snapshots.issue(toSnapshot(built.row, route, built.nowMs));
  }

  async function handoff(snap: DispatchSnapshot): Promise<Handoff | null> {
    const hint = snapshots.read(snap);
    if (hint === null) throw new CustodyRefusal('invalid-input');
    return database.transaction(storyExecutionPolicies.ack, async (tx) => {
      // Owner -> custody locks and fresh immutable validation; unknown/corrupt refuses.
      const { binding, row } = await locks.lockExecution(
        tx,
        hint.scope.operationId,
        'observe',
      );
      const fresh = toSnapshot(row, route, 0);
      if (
        !sameScope(fresh.scope, hint.scope) ||
        fresh.captureSha !== hint.captureSha ||
        !sameBytes(fresh.start, hint.start) ||
        fresh.route.length !== hint.route.length ||
        fresh.route.some((v, i) => v !== hint.route[i])
      ) {
        throw new CustodyRefusal('provenance');
      }
      if (row.runId !== null) {
        // Bound handoff only with the durable prior reservation and verified positive
        // correspondence, and an owner that left the admitted phase together with custody.
        if (
          row.startCount < 1 ||
          row.startCount > 3 ||
          row.reservationId === null ||
          row.reservedAt === null ||
          !row.positiveSeen ||
          row.candidateRunId !== row.runId ||
          row.boundAt === null
        ) {
          throw new CustodyRefusal('unreserved-native');
        }
        if (binding.phase === 'admitted') throw new CustodyRefusal('conflict');
        return { kind: 'bound', runId: row.runId as NativeRunId };
      }
      if (row.phase === 'parked' && row.reason !== null) {
        // Exact park retains owner evidence: an owner still merely admitted has not durably
        // recorded the disposition, so there is no handoff.
        if (binding.phase === 'admitted') return null;
        return { kind: 'parked', reason: row.reason as Reason };
      }
      // Unbound dispatching (or unbound owner-held) state is not a handoff.
      return null;
    });
  }

  return Object.freeze({ initialize, snapshot, handoff });
}
