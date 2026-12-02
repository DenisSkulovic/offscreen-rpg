/**
 * Private locked execution/capture and native context predicates (CONSTRUCTION 2.2;
 * CONTRACT section 3). Not exported from the package index: only trusted server composition
 * (D6-E1-08 and later) imports it. Every function runs inside a caller-owned managed
 * transaction; there is no network access and no second transaction here.
 */
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { eq, and, isNull, isNotNull, sql } from 'drizzle-orm';
import { storyExecution } from '../persistence/execution.js';
import {
  FIXTURE_QUEUE,
  FIXTURE_WORKFLOW_TYPE,
  workflowIdForMission,
} from '../contracts/identity.js';
import type { LocalId } from '../contracts/identity.js';
import {
  parseCapture,
  parsePreparation,
  parseStart,
} from '../contracts/tuples.js';
import { CodecError, decodeExact } from './codec.js';
import type { ExactBytes } from './codec.js';
import type { Action, Binding, FixtureAuthorityPort, Tx } from './authority.js';
import type {
  ActivityName,
  ExecutionPhase,
  HostRoute,
  NativeOrigin,
  OpRef,
} from './dispatch-types.js';
import { CustodyRefusal } from './errors.js';

export type ExecutionRow = typeof storyExecution.$inferSelect;

export type LockedExecution = Readonly<{
  binding: Binding;
  row: ExecutionRow;
  /** Authoritative DB clock, whole milliseconds, read once after all locks. */
  nowMs: number;
}>;

const MAX_VERSION = 2147483647;

function sameBytes(a: ExactBytes, b: ExactBytes): boolean {
  if (a.sha256 !== b.sha256 || a.bytes.length !== b.bytes.length) return false;
  for (let i = 0; i < a.bytes.length; i += 1) {
    if (a.bytes[i] !== b.bytes[i]) return false;
  }
  return true;
}

function ms(d: Date | null): number | null {
  return d === null ? null : d.getTime();
}

/** Verify a stored byte/hash pair through its fixed parser; any codec failure is provenance. */
function decodeStored<T>(
  bytes: Uint8Array,
  sha256: string,
  parse: (v: unknown) => T | null,
): T {
  try {
    return decodeExact(
      { bytes, sha256: sha256 as ExactBytes['sha256'] },
      parse,
    );
  } catch (e) {
    if (e instanceof CodecError) throw new CustodyRefusal('provenance');
    throw e;
  }
}

/**
 * `Tx` is declared by @offscreen/db against its own resolution of drizzle-orm; re-view it with
 * this package's declarations (same runtime object, no behavior change).
 */
type Q = NodePgDatabase<Record<string, never>>;
const q = (tx: Tx): Q => tx as unknown as Q;

async function readDbNowMs(tx: Tx): Promise<number> {
  const res = (await q(tx).execute(
    sql`select floor(extract(epoch from clock_timestamp()) * 1000)::text as ms`,
  )) as unknown as { rows: ReadonlyArray<{ ms: unknown }> };
  const raw = res.rows[0]?.ms;
  const n = typeof raw === 'string' ? Number(raw) : NaN;
  if (!Number.isSafeInteger(n)) throw new CustodyRefusal('stale');
  return n;
}

/** Immutable captured scope, route, start and preparation pairs against the locked rows. */
function validateImmutable(
  binding: Binding,
  row: ExecutionRow,
  route: HostRoute,
  operationId: LocalId,
): void {
  const s = binding.scope;
  if (
    s.operationId !== operationId ||
    row.operationId !== s.operationId ||
    row.missionId !== s.missionId ||
    row.ownerId !== s.ownerId ||
    row.campaignId !== s.campaignId ||
    row.sceneId !== s.reservedSceneId
  ) {
    throw new CustodyRefusal('provenance');
  }
  // Capture: bytes AND hash, no hash-only shortcut.
  const stored: ExactBytes = {
    bytes: row.capture,
    sha256: row.captureSha as ExactBytes['sha256'],
  };
  if (!sameBytes(stored, binding.capture)) {
    throw new CustodyRefusal('provenance');
  }
  const capture = decodeStored(row.capture, row.captureSha, parseCapture);
  const cs = capture[1];
  if (
    cs[0] !== s.ownerId ||
    cs[1] !== s.campaignId ||
    cs[2] !== s.operationId ||
    cs[3] !== s.missionId ||
    cs[4] !== s.reservedSceneId ||
    capture[3] !== binding.baseSequence ||
    capture[4] !== binding.baseSceneId ||
    capture[5] !== binding.viewId ||
    capture[6] !== binding.grantEpoch
  ) {
    throw new CustodyRefusal('provenance');
  }
  // Route: trusted admitted host route plus fixed mission-derived workflow descriptor.
  if (
    row.namespaceId !== route.namespaceId ||
    row.namespaceName !== route.namespaceName ||
    row.bundleSha !== route.bundleSha ||
    row.workflowId !== workflowIdForMission(s.missionId) ||
    row.workflowType !== FIXTURE_WORKFLOW_TYPE ||
    row.queue !== FIXTURE_QUEUE
  ) {
    throw new CustodyRefusal('provenance');
  }
  // Start tuple.
  const start = decodeStored(row.startBytes, row.startSha, parseStart);
  if (
    start[1] !== s.operationId ||
    start[2] !== s.missionId ||
    start[3] !== row.captureSha ||
    start[4] !== row.bundleSha
  ) {
    throw new CustodyRefusal('provenance');
  }
  // Preparation pair (when saved).
  if (row.prepareBytes !== null || row.prepareSha !== null) {
    if (row.prepareBytes === null || row.prepareSha === null) {
      throw new CustodyRefusal('provenance');
    }
    const prep = decodeStored(
      row.prepareBytes,
      row.prepareSha,
      parsePreparation,
    );
    if (
      prep[1] !== row.captureSha ||
      prep[3] !== binding.viewId ||
      prep[4] !== binding.grantEpoch
    ) {
      throw new CustodyRefusal('provenance');
    }
  }
}

export type Locks = Readonly<{
  lockExecution(
    tx: Tx,
    operationId: LocalId,
    action: Action,
  ): Promise<LockedExecution>;
  lockNative(
    tx: Tx,
    ref: OpRef,
    action: Action,
    origin: NativeOrigin,
    activity: ActivityName,
  ): Promise<LockedExecution>;
}>;

export function createLocks(deps: {
  authority: FixtureAuthorityPort;
  route: HostRoute;
}): Locks {
  const { authority, route } = deps;

  async function lockExecution(
    tx: Tx,
    operationId: LocalId,
    action: Action,
  ): Promise<LockedExecution> {
    // Owner -> campaign -> operation via the authority, then the execution row.
    const binding = await authority.lock(tx, operationId, action);
    if (binding === null) throw new CustodyRefusal('missing');
    const rows = await q(tx)
      .select()
      .from(storyExecution)
      .where(eq(storyExecution.operationId, operationId))
      .for('update');
    if (rows.length !== 1) throw new CustodyRefusal('missing');
    const row = rows[0] as ExecutionRow;
    validateImmutable(binding, row, route, operationId);
    // One authoritative clock read per decision, after every lock.
    const nowMs = await readDbNowMs(tx);
    return Object.freeze({ binding, row, nowMs });
  }

  async function lockNative(
    tx: Tx,
    ref: OpRef,
    action: Action,
    origin: NativeOrigin,
    activity: ActivityName,
  ): Promise<LockedExecution> {
    const locked = await lockExecution(tx, ref.operationId, action);
    const { row, binding, nowMs } = locked;
    if (row.missionId !== ref.missionId) {
      throw new CustodyRefusal('provenance');
    }
    // Immutable origin only: never a phase or deadline decision.
    if (
      origin.isLocal !== false ||
      origin.namespaceId !== row.namespaceId ||
      origin.namespaceName !== row.namespaceName ||
      origin.workflowId !== row.workflowId ||
      origin.workflowType !== row.workflowType ||
      origin.activityType !== activity ||
      origin.activityId !== `fixture.${activity}.v1`
    ) {
      throw new CustodyRefusal('provenance');
    }
    // Prior committed start reservation for the immutable descriptor.
    const reserved =
      row.startCount >= 1 &&
      row.startCount <= 3 &&
      row.reservationId !== null &&
      row.reservedAt !== null;
    if (row.runId !== null) {
      if (!reserved) throw new CustodyRefusal('unreserved-native');
      if (origin.runId !== row.runId) throw new CustodyRefusal('provenance');
      return locked;
    }
    // Unbound: only a matching gate, active dispatching exact route, current bind window.
    if (
      activity !== 'gate' ||
      !binding.active ||
      row.phase !== 'dispatching' ||
      nowMs >= row.bindUntil.getTime() ||
      (row.candidateRunId !== null && origin.runId !== row.candidateRunId)
    ) {
      throw new CustodyRefusal('provenance');
    }
    if (!reserved) throw new CustodyRefusal('unreserved-native');
    throw new CustodyRefusal('pending-binding');
  }

  return Object.freeze({ lockExecution, lockNative });
}

function liveChecks(locked: LockedExecution): void {
  const { binding, row, nowMs } = locked;
  if (!binding.active) throw new CustodyRefusal('authority-revoked');
  if (row.runId === null) throw new CustodyRefusal('stale');
  if (row.terminalSeenAt !== null) throw new CustodyRefusal('native-terminal');
  const exec = ms(row.executeUntil);
  const obs = ms(row.observeUntil);
  if (exec === null || obs === null || nowMs >= exec || nowMs >= obs) {
    throw new CustodyRefusal('deadline');
  }
}

/** Active owner/frontier/view/epoch, owner running, before both deadlines, no terminal seen. */
export function requireLive(locked: LockedExecution): void {
  if (locked.binding.phase !== 'running') throw new CustodyRefusal('stale');
  liveChecks(locked);
}

/** requireLive plus the exact fresh execution phase. */
export function requireFresh(
  locked: LockedExecution,
  phase: ExecutionPhase,
): void {
  requireLive(locked);
  if (locked.row.phase !== phase) throw new CustodyRefusal('stale');
}

const NON_SUCCESS_STATUSES: ReadonlySet<string> = new Set([
  'denied',
  'failed',
  'limit-reached',
  'uncertain',
]);

/**
 * Only freezeTerminal exact non-success replay: same live scope/deadline/terminal checks, but
 * the retained non-success owner disposition (held/rejected/uncertain, matching the row) is
 * permitted instead of owner running.
 */
export function requireFreezeReplayLive(
  locked: LockedExecution,
  deliveryStatus: string,
): void {
  if (!NON_SUCCESS_STATUSES.has(deliveryStatus)) {
    throw new CustodyRefusal('conflict');
  }
  const p = locked.row.phase;
  if (
    (p !== 'held' && p !== 'rejected' && p !== 'uncertain') ||
    locked.binding.phase !== p
  ) {
    throw new CustodyRefusal('stale');
  }
  liveChecks(locked);
}

type NullableColumn =
  | 'reservationId'
  | 'reservedAt'
  | 'nextStartAt'
  | 'candidateRunId'
  | 'runId'
  | 'boundAt'
  | 'terminalSeenAt'
  | 'executeUntil'
  | 'observeUntil'
  | 'reason'
  | 'dueAt'
  | 'observeUntil'
  | 'pubReservationId'
  | 'pubReservedAt'
  | 'pubNextAt'
  | 'pubUntil'
  | 'prepareBytes'
  | 'prepareSha';

export type CasExpect = Readonly<{
  phase: ExecutionPhase;
  isNull?: readonly NullableColumn[];
  isNotNull?: readonly NullableColumn[];
}>;

export type CasSet = Partial<
  Omit<
    typeof storyExecution.$inferInsert,
    'operationId' | 'version' | 'capture' | 'captureSha'
  >
>;

function same(a: unknown, b: unknown): boolean {
  if (a instanceof Date && b instanceof Date)
    return a.getTime() === b.getTime();
  if (a instanceof Uint8Array && b instanceof Uint8Array) {
    return a.length === b.length && a.every((x, i) => x === b[i]);
  }
  return Object.is(a, b);
}

/**
 * Compare-and-set by operation, version, expected phase and nullable predicates. Version
 * increments once and only on an actual change, never past 2147483647 (refused before any
 * mutation). Exactly one returned row; zero is an explicit stale refusal.
 */
export async function casExecution(
  tx: Tx,
  locked: LockedExecution,
  expect: CasExpect,
  set: CasSet,
): Promise<LockedExecution> {
  const { row } = locked;
  const changed = (Object.keys(set) as Array<keyof CasSet>).some(
    (k) => !same(set[k], row[k as keyof ExecutionRow]),
  );
  if (!changed) return locked;
  if (row.version >= MAX_VERSION) throw new CustodyRefusal('conflict');
  const conds = [
    eq(storyExecution.operationId, row.operationId),
    eq(storyExecution.version, row.version),
    eq(storyExecution.phase, expect.phase),
    ...(expect.isNull ?? []).map((c) => isNull(storyExecution[c])),
    ...(expect.isNotNull ?? []).map((c) => isNotNull(storyExecution[c])),
  ];
  const updated = await q(tx)
    .update(storyExecution)
    .set({ ...set, version: row.version + 1 })
    .where(and(...conds))
    .returning();
  if (updated.length !== 1) throw new CustodyRefusal('stale');
  return Object.freeze({
    binding: locked.binding,
    row: updated[0] as ExecutionRow,
    nowMs: locked.nowMs,
  });
}
