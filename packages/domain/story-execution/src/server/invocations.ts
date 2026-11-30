/**
 * Preparation and invocation reservation (CONTRACT sections 2-3 PriorRead; SCHEMA section 3
 * step 5; CONSTRUCTION 2.2 replay table). T01 owns only `prepare` (store once from the capture,
 * replay exact bytes) and `reserve` (one logical invocation per ordinal under exact origin and
 * live authority; the fixture owner reservation is made in the same transaction). T02 adds
 * `settle` (owner settlement and the immutable D06 effect receipt in one transaction) and
 * `present` (exact alias tuple saved once, from the owner's own settled row, in a separate
 * transaction); a PresentedRef is returned only after that commit.
 *
 * Every method is one managed transaction through the shared locks: authority first (owner,
 * campaign, operation), then the execution row, then invocation rows ascending ordinal, then
 * owner effects. Stage reserve never calls the owner unless ordinal 1 is exactly presented:
 * D06 matches the caller's returned PresentedRef against its persisted ordinal-1 state,
 * presentation and receipt, recomputes the original read request, reads the owner receipt and
 * value, and passes a detached PriorRead to the owner, on fresh reserve and on every replay.
 * No network and no nested transaction under SQL locks.
 */
import { randomUUID } from 'node:crypto';
import { types } from 'node:util';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { and, asc, eq } from 'drizzle-orm';
import type { Database } from '@offscreen/db';
import { isLocalId, isSha256 } from '../contracts/identity.js';
import type { LocalId, Sha256 } from '../contracts/identity.js';
import {
  CAPABILITY_READ,
  CAPABILITY_STAGE,
  INVOKE_TAG,
  PREPARE_TAG,
  RECIPE,
  parseCapture,
  parseEffectReceipt,
  parseInvocationRequest,
  parsePresentation,
  parsePreparation,
} from '../contracts/tuples.js';
import type { InvocationOrdinal } from '../contracts/tuples.js';
import { storyExecutionInvocation } from '../persistence/invocation.js';
import type { FixtureAuthorityPort, PriorRead, Tx } from './authority.js';
import { CodecError, decodeExact, encodeExact } from './codec.js';
import type { ExactBytes } from './codec.js';
import type {
  NativeOrigin,
  OpRef,
  PreparedRef,
  PresentedRef,
} from './dispatch-types.js';
import { CustodyRefusal } from './errors.js';
import { casExecution, requireFresh, requireLive } from './lock.js';
import type { ExecutionRow, LockedExecution, Locks } from './lock.js';
import { storyExecutionPolicies } from './policy.js';

export type InvocationReservationRef = Readonly<{
  ordinal: InvocationOrdinal;
  invocationId: LocalId;
  requestSha: Sha256;
  ownerReceiptId: LocalId;
  state: 'reserved' | 'settled' | 'presented';
}>;

export type InvocationSettlementRef = InvocationReservationRef &
  Readonly<{ effectSha: Sha256 }>;

export interface Invocations {
  /** Store the exact preparation once from the capture; replay returns the same ref. */
  prepare(ref: OpRef, origin: NativeOrigin): Promise<PreparedRef>;
  /**
   * Reserve (or replay) exact logical invocation `ordinal`. Ordinal 2 requires the exact
   * PresentedRef returned for ordinal 1; ordinal 1 requires `readRef` to be null.
   */
  reserve(
    prepared: PreparedRef,
    ordinal: InvocationOrdinal,
    origin: NativeOrigin,
    readRef: PresentedRef | null,
  ): Promise<InvocationReservationRef>;
  /**
   * Settle (or replay) exact logical invocation `ordinal`: owner settlement plus the immutable
   * effect receipt in one transaction. Ordinal 2 revalidates `readRef` independently.
   */
  settle(
    prepared: PreparedRef,
    ordinal: InvocationOrdinal,
    origin: NativeOrigin,
    readRef: PresentedRef | null,
  ): Promise<InvocationSettlementRef>;
  /** Save the exact presentation once (separate transaction) and return the committed ref. */
  present(
    prepared: PreparedRef,
    ordinal: InvocationOrdinal,
    origin: NativeOrigin,
  ): Promise<PresentedRef>;
}

export type InvocationsDeps = Readonly<{
  database: Pick<Database, 'transaction'>;
  authority: FixtureAuthorityPort;
  locks: Locks;
}>;

type InvocationRow = typeof storyExecutionInvocation.$inferSelect;

/** Same runtime object as Tx, viewed with this package's drizzle declarations (as lock.ts). */
type Q = NodePgDatabase<Record<string, never>>;
const q = (tx: Tx): Q => tx as unknown as Q;

function pair(bytes: Uint8Array, sha256: string): ExactBytes {
  return { bytes, sha256: sha256 as Sha256 };
}

function sameBytes(a: ExactBytes, b: ExactBytes): boolean {
  if (a.sha256 !== b.sha256 || a.bytes.length !== b.bytes.length) return false;
  for (let i = 0; i < a.bytes.length; i += 1) {
    if (a.bytes[i] !== b.bytes[i]) return false;
  }
  return true;
}

function copy(b: ExactBytes): ExactBytes {
  return Object.freeze({ bytes: Uint8Array.from(b.bytes), sha256: b.sha256 });
}

/** Stored or caller bytes through a fixed parser; any codec failure is a provenance refusal. */
function decodeOrRefuse<T>(
  p: ExactBytes,
  parse: (v: unknown) => T | null,
  reason: 'provenance' | 'invalid-input' = 'provenance',
): T {
  try {
    return decodeExact(p, parse);
  } catch (e) {
    if (e instanceof CodecError) throw new CustodyRefusal(reason);
    throw e;
  }
}

function encodeOrRefuse<T>(value: unknown, parse: (v: unknown) => T | null) {
  try {
    return encodeExact(value, parse);
  } catch (e) {
    if (e instanceof CodecError) throw new CustodyRefusal('invalid-input');
    throw e;
  }
}

/** Own data fields of a plain caller object; proxies/accessors refuse before any caller code. */
function ownFields(
  value: unknown,
  keys: readonly string[],
): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || types.isProxy(value)) {
    throw new CustodyRefusal('invalid-input');
  }
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const d = Object.getOwnPropertyDescriptor(value, k);
    if (d === undefined || !('value' in d)) {
      throw new CustodyRefusal('invalid-input');
    }
    out[k] = d.value;
  }
  return out;
}

function detachOpRef(ref: unknown): OpRef {
  const f = ownFields(ref, ['operationId', 'missionId']);
  if (!isLocalId(f.operationId) || !isLocalId(f.missionId)) {
    throw new CustodyRefusal('invalid-input');
  }
  return Object.freeze({
    operationId: f.operationId,
    missionId: f.missionId,
  });
}

function detachPrepared(ref: unknown): PreparedRef {
  const f = ownFields(ref, ['operationId', 'missionId', 'prepareSha']);
  if (
    !isLocalId(f.operationId) ||
    !isLocalId(f.missionId) ||
    !isSha256(f.prepareSha)
  ) {
    throw new CustodyRefusal('invalid-input');
  }
  return Object.freeze({
    operationId: f.operationId,
    missionId: f.missionId,
    prepareSha: f.prepareSha,
  });
}

function detachPresented(ref: unknown): PresentedRef {
  const f = ownFields(ref, [
    'ordinal',
    'invocationId',
    'requestSha',
    'effectSha',
    'presentationSha',
  ]);
  if (
    (f.ordinal !== 1 && f.ordinal !== 2) ||
    !isLocalId(f.invocationId) ||
    !isSha256(f.requestSha) ||
    !isSha256(f.effectSha) ||
    !isSha256(f.presentationSha)
  ) {
    throw new CustodyRefusal('invalid-input');
  }
  return Object.freeze({
    ordinal: f.ordinal,
    invocationId: f.invocationId,
    requestSha: f.requestSha,
    effectSha: f.effectSha,
    presentationSha: f.presentationSha,
  });
}

/** Exact preparation tuple recomputed from the locked capture and binding. */
function expectedPreparation(row: ExecutionRow): ExactBytes {
  const capture = decodeOrRefuse(
    pair(row.capture, row.captureSha),
    parseCapture,
  );
  const e = encodeOrRefuse(
    [PREPARE_TAG, row.captureSha, RECIPE, capture[5], capture[6]],
    parsePreparation,
  );
  return { bytes: e.bytes, sha256: e.sha256 };
}

/** Exact invocation request recomputed from preparation and capture for `ordinal`. */
function expectedRequest(
  row: ExecutionRow,
  ordinal: InvocationOrdinal,
): ExactBytes {
  if (row.prepareBytes === null || row.prepareSha === null) {
    throw new CustodyRefusal('stale');
  }
  const capture = decodeOrRefuse(
    pair(row.capture, row.captureSha),
    parseCapture,
  );
  const prep = decodeOrRefuse(
    pair(row.prepareBytes, row.prepareSha),
    parsePreparation,
  );
  const e = encodeOrRefuse(
    [
      INVOKE_TAG,
      capture[1],
      row.prepareSha,
      ordinal,
      ordinal === 1 ? CAPABILITY_READ : CAPABILITY_STAGE,
      prep[3],
      prep[4],
    ],
    parseInvocationRequest,
  );
  return { bytes: e.bytes, sha256: e.sha256 };
}

const ACTIVITY_FOR = { 1: 'read', 2: 'stage' } as const;

export function createInvocations(deps: InvocationsDeps): Invocations {
  const { database, authority, locks } = deps;

  /** Invocation rows for the operation, locked ascending ordinal (after the execution row). */
  async function lockInvocations(
    tx: Tx,
    operationId: LocalId,
  ): Promise<InvocationRow[]> {
    return q(tx)
      .select()
      .from(storyExecutionInvocation)
      .where(eq(storyExecutionInvocation.operationId, operationId))
      .orderBy(asc(storyExecutionInvocation.ordinal))
      .for('update');
  }

  /** Immutable coordinate fields of a stored invocation against the exact expected values. */
  function requireCoordinate(
    inv: InvocationRow,
    locked: LockedExecution,
    ordinal: InvocationOrdinal,
    request: ExactBytes,
    activityId: string,
  ): void {
    const { row } = locked;
    if (
      inv.ordinal !== ordinal ||
      inv.operationId !== row.operationId ||
      inv.missionId !== row.missionId ||
      inv.runId !== row.runId ||
      inv.activityId !== activityId ||
      inv.capability !== (ordinal === 1 ? CAPABILITY_READ : CAPABILITY_STAGE) ||
      !sameBytes(pair(inv.requestBytes, inv.requestSha), request)
    ) {
      throw new CustodyRefusal('conflict');
    }
  }

  /**
   * Prove ordinal 1 is exactly presented and build the detached PriorRead. Refuses a read that
   * is merely settled, a crossed ref, a changed request, or an owner receipt/value mismatch.
   */
  async function priorReadFor(
    tx: Tx,
    locked: LockedExecution,
    rows: readonly InvocationRow[],
    readRef: PresentedRef,
  ): Promise<PriorRead> {
    const inv = rows.find((r) => r.ordinal === 1);
    if (inv === undefined) throw new CustodyRefusal('stale');
    if (
      inv.state !== 'presented' ||
      inv.effectBytes === null ||
      inv.effectSha === null ||
      inv.presentationBytes === null ||
      inv.presentationSha === null
    ) {
      // Correctly settled but unpresented never proves presentation.
      throw new CustodyRefusal('stale');
    }
    // The returned PresentedRef must be exactly what D06 persisted for ordinal 1.
    if (
      readRef.ordinal !== 1 ||
      readRef.invocationId !== inv.invocationId ||
      readRef.requestSha !== inv.requestSha ||
      readRef.effectSha !== inv.effectSha ||
      readRef.presentationSha !== inv.presentationSha
    ) {
      throw new CustodyRefusal('conflict');
    }
    // Recompute the exact original read request; compare bytes and digest.
    const request = expectedRequest(locked.row, 1);
    requireCoordinate(inv, locked, 1, request, 'fixture.read.v1');
    const receipt = pair(inv.effectBytes, inv.effectSha);
    const presentation = pair(inv.presentationBytes, inv.presentationSha);
    const effect = decodeOrRefuse(receipt, parseEffectReceipt);
    const shown = decodeOrRefuse(presentation, parsePresentation);
    if (
      effect[1] !== inv.invocationId ||
      effect[2] !== inv.requestSha ||
      effect[3] !== 'read' ||
      effect[4] !== inv.ownerReceiptId ||
      shown[0] !== 1 ||
      shown[1] !== inv.invocationId ||
      shown[2] !== inv.requestSha ||
      shown[3] !== inv.effectSha ||
      shown[5] !== effect[5]
    ) {
      throw new CustodyRefusal('conflict');
    }
    // Owner's own settled read row: receipt and value must equal D06's saved correspondence.
    const owner = await authority.readEffect(
      tx,
      locked.binding,
      inv.invocationId as LocalId,
    );
    if (owner === null) throw new CustodyRefusal('conflict');
    if (
      !sameBytes(owner.receipt, receipt) ||
      owner.value.sha256 !== effect[5]
    ) {
      throw new CustodyRefusal('conflict');
    }
    return Object.freeze({
      invocationId: inv.invocationId as LocalId,
      request: copy(request),
      receipt: copy(receipt),
      value: copy(owner.value),
      presentation: copy(presentation),
    });
  }

  async function prepare(
    refIn: OpRef,
    origin: NativeOrigin,
  ): Promise<PreparedRef> {
    const ref = detachOpRef(refIn);
    if (typeof origin !== 'object' || origin === null) {
      throw new CustodyRefusal('provenance');
    }
    return database.transaction(
      storyExecutionPolicies.prepare,
      async (tx): Promise<PreparedRef> => {
        const locked = await locks.lockNative(
          tx,
          ref,
          'prepare',
          origin,
          'prepare',
        );
        requireLive(locked);
        const { row } = locked;
        const expected = expectedPreparation(row);
        if (row.prepareBytes !== null || row.prepareSha !== null) {
          // Replay: exact saved bytes from the capture; later phase permitted while live.
          if (
            row.prepareBytes === null ||
            row.prepareSha === null ||
            !sameBytes(pair(row.prepareBytes, row.prepareSha), expected)
          ) {
            throw new CustodyRefusal('conflict');
          }
        } else {
          requireFresh(locked, 'executing');
          await casExecution(
            tx,
            locked,
            { phase: 'executing', isNull: ['prepareBytes', 'prepareSha'] },
            { prepareBytes: expected.bytes, prepareSha: expected.sha256 },
          );
        }
        return Object.freeze({
          operationId: row.operationId as LocalId,
          missionId: row.missionId as LocalId,
          prepareSha: expected.sha256,
        });
      },
    );
  }

  async function reserve(
    preparedIn: PreparedRef,
    ordinal: InvocationOrdinal,
    origin: NativeOrigin,
    readRefIn: PresentedRef | null,
  ): Promise<InvocationReservationRef> {
    const prepared = detachPrepared(preparedIn);
    if (ordinal !== 1 && ordinal !== 2) {
      throw new CustodyRefusal('invalid-input');
    }
    if (typeof origin !== 'object' || origin === null) {
      throw new CustodyRefusal('provenance');
    }
    if ((ordinal === 1) !== (readRefIn === null)) {
      throw new CustodyRefusal('invalid-input');
    }
    const readRef = readRefIn === null ? null : detachPresented(readRefIn);
    const activity = ACTIVITY_FOR[ordinal];
    return database.transaction(
      storyExecutionPolicies.invoke,
      async (tx): Promise<InvocationReservationRef> => {
        const locked = await locks.lockNative(
          tx,
          { operationId: prepared.operationId, missionId: prepared.missionId },
          'reserve-invocation',
          origin,
          activity,
        );
        requireLive(locked);
        const { row, binding } = locked;
        // Saved preparation must exist and be exactly the caller's prepared ref.
        if (row.prepareBytes === null || row.prepareSha === null) {
          throw new CustodyRefusal('stale');
        }
        if (
          row.prepareSha !== prepared.prepareSha ||
          !sameBytes(
            pair(row.prepareBytes, row.prepareSha),
            expectedPreparation(row),
          )
        ) {
          throw new CustodyRefusal('conflict');
        }
        const request = expectedRequest(row, ordinal);
        // Invocation rows locked ascending ordinal before any owner effect access.
        const rows = await lockInvocations(tx, row.operationId as LocalId);
        const own = rows.find((r) => r.ordinal === ordinal);
        if (own === undefined && ordinal === 2 && rows.length === 0) {
          throw new CustodyRefusal('stale');
        }
        // Prior read is validated on the fresh path and on every replay.
        const priorRead =
          readRef === null
            ? null
            : await priorReadFor(tx, locked, rows, readRef);
        if (own !== undefined) {
          requireCoordinate(own, locked, ordinal, request, origin.activityId);
        } else {
          // Fresh mutation only while executing; no stage after the phase advanced.
          requireFresh(locked, 'executing');
        }
        const invocationId =
          own === undefined
            ? (randomUUID() as LocalId)
            : (own.invocationId as LocalId);
        // Owner reservation in the same transaction; exact replay returns the same receipt ID.
        const reservation = await authority.reserveEffect(
          tx,
          binding,
          invocationId,
          copy(request),
          priorRead,
        );
        if (
          reservation.invocationId !== invocationId ||
          reservation.requestSha !== request.sha256
        ) {
          throw new CustodyRefusal('conflict');
        }
        if (own !== undefined) {
          if (reservation.ownerReceiptId !== own.ownerReceiptId) {
            throw new CustodyRefusal('conflict');
          }
          return Object.freeze({
            ordinal,
            invocationId,
            requestSha: request.sha256,
            ownerReceiptId: own.ownerReceiptId as LocalId,
            state: own.state as InvocationReservationRef['state'],
          });
        }
        if (!isLocalId(reservation.ownerReceiptId)) {
          throw new CustodyRefusal('conflict');
        }
        const inserted = await q(tx)
          .insert(storyExecutionInvocation)
          .values({
            invocationId,
            operationId: row.operationId,
            missionId: row.missionId,
            runId: row.runId as string,
            ordinal,
            activityId: origin.activityId,
            capability: ordinal === 1 ? CAPABILITY_READ : CAPABILITY_STAGE,
            requestBytes: request.bytes,
            requestSha: request.sha256,
            ownerReceiptId: reservation.ownerReceiptId,
            state: 'reserved',
          })
          .returning({ id: storyExecutionInvocation.invocationId });
        if (inserted.length !== 1) throw new CustodyRefusal('conflict');
        return Object.freeze({
          ordinal,
          invocationId,
          requestSha: request.sha256,
          ownerReceiptId: reservation.ownerReceiptId,
          state: 'reserved' as const,
        });
      },
    );
  }

  /**
   * Shared opening of settle/present: origin, live authority, exact saved preparation, then the
   * invocation rows ascending ordinal. The reserved coordinate must already exist.
   */
  async function openExisting(
    tx: Tx,
    prepared: PreparedRef,
    ordinal: InvocationOrdinal,
    origin: NativeOrigin,
  ): Promise<{
    locked: LockedExecution;
    rows: InvocationRow[];
    own: InvocationRow;
    request: ExactBytes;
  }> {
    const locked = await locks.lockNative(
      tx,
      { operationId: prepared.operationId, missionId: prepared.missionId },
      'settle-invocation',
      origin,
      ACTIVITY_FOR[ordinal],
    );
    requireLive(locked);
    const { row } = locked;
    if (row.prepareBytes === null || row.prepareSha === null) {
      throw new CustodyRefusal('stale');
    }
    if (
      row.prepareSha !== prepared.prepareSha ||
      !sameBytes(
        pair(row.prepareBytes, row.prepareSha),
        expectedPreparation(row),
      )
    ) {
      throw new CustodyRefusal('conflict');
    }
    const request = expectedRequest(row, ordinal);
    const rows = await lockInvocations(tx, row.operationId as LocalId);
    const own = rows.find((r) => r.ordinal === ordinal);
    // Neither phase creates a missing reservation.
    if (own === undefined) throw new CustodyRefusal('stale');
    requireCoordinate(own, locked, ordinal, request, origin.activityId);
    return { locked, rows, own, request };
  }

  /** Owner's own settled row must equal the exact receipt and fixed value hash. */
  async function ownerSettled(
    tx: Tx,
    locked: LockedExecution,
    own: InvocationRow,
    receipt: ExactBytes,
  ): Promise<void> {
    const effect = decodeOrRefuse(receipt, parseEffectReceipt);
    if (
      effect[1] !== own.invocationId ||
      effect[2] !== own.requestSha ||
      effect[3] !== ACTIVITY_FOR[own.ordinal as InvocationOrdinal] ||
      effect[4] !== own.ownerReceiptId
    ) {
      throw new CustodyRefusal('conflict');
    }
    const owner = await authority.readEffect(
      tx,
      locked.binding,
      own.invocationId as LocalId,
    );
    if (
      owner === null ||
      !sameBytes(owner.receipt, receipt) ||
      owner.value.sha256 !== effect[5]
    ) {
      throw new CustodyRefusal('conflict');
    }
  }

  function settlementRef(
    own: InvocationRow,
    state: InvocationReservationRef['state'],
    effectSha: string,
  ): InvocationSettlementRef {
    return Object.freeze({
      ordinal: own.ordinal as InvocationOrdinal,
      invocationId: own.invocationId as LocalId,
      requestSha: own.requestSha as Sha256,
      ownerReceiptId: own.ownerReceiptId as LocalId,
      state,
      effectSha: effectSha as Sha256,
    });
  }

  async function settle(
    preparedIn: PreparedRef,
    ordinal: InvocationOrdinal,
    origin: NativeOrigin,
    readRefIn: PresentedRef | null,
  ): Promise<InvocationSettlementRef> {
    const prepared = detachPrepared(preparedIn);
    if (ordinal !== 1 && ordinal !== 2) {
      throw new CustodyRefusal('invalid-input');
    }
    if (typeof origin !== 'object' || origin === null) {
      throw new CustodyRefusal('provenance');
    }
    if ((ordinal === 1) !== (readRefIn === null)) {
      throw new CustodyRefusal('invalid-input');
    }
    const readRef = readRefIn === null ? null : detachPresented(readRefIn);
    return database.transaction(
      storyExecutionPolicies.settle,
      async (tx): Promise<InvocationSettlementRef> => {
        const { locked, rows, own } = await openExisting(
          tx,
          prepared,
          ordinal,
          origin,
        );
        // Prior read is independently revalidated on the fresh path and on every replay.
        const priorRead =
          readRef === null
            ? null
            : await priorReadFor(tx, locked, rows, readRef);
        const fresh = own.state === 'reserved';
        if (fresh) {
          // Fresh mutation only while executing; replays stay allowed while live.
          requireFresh(locked, 'executing');
        } else if (own.effectBytes === null || own.effectSha === null) {
          throw new CustodyRefusal('conflict');
        }
        // Owner settlement is itself exact-replayable and returns the immutable receipt.
        const receipt = await authority.settleEffect(
          tx,
          locked.binding,
          Object.freeze({
            invocationId: own.invocationId as LocalId,
            requestSha: own.requestSha as Sha256,
            ownerReceiptId: own.ownerReceiptId as LocalId,
          }),
          priorRead,
        );
        const exact = copy(receipt);
        await ownerSettled(tx, locked, own, exact);
        if (!fresh) {
          if (!sameBytes(pair(own.effectBytes!, own.effectSha!), exact)) {
            throw new CustodyRefusal('conflict');
          }
          return settlementRef(
            own,
            own.state as InvocationReservationRef['state'],
            own.effectSha!,
          );
        }
        const updated = await q(tx)
          .update(storyExecutionInvocation)
          .set({
            state: 'settled',
            effectBytes: exact.bytes,
            effectSha: exact.sha256,
          })
          .where(
            and(
              eq(storyExecutionInvocation.invocationId, own.invocationId),
              eq(storyExecutionInvocation.state, 'reserved'),
            ),
          )
          .returning({ id: storyExecutionInvocation.invocationId });
        if (updated.length !== 1) throw new CustodyRefusal('conflict');
        return settlementRef(own, 'settled', exact.sha256);
      },
    );
  }

  async function present(
    preparedIn: PreparedRef,
    ordinal: InvocationOrdinal,
    origin: NativeOrigin,
  ): Promise<PresentedRef> {
    const prepared = detachPrepared(preparedIn);
    if (ordinal !== 1 && ordinal !== 2) {
      throw new CustodyRefusal('invalid-input');
    }
    if (typeof origin !== 'object' || origin === null) {
      throw new CustodyRefusal('provenance');
    }
    return database.transaction(
      storyExecutionPolicies.present,
      async (tx): Promise<PresentedRef> => {
        const { locked, own } = await openExisting(
          tx,
          prepared,
          ordinal,
          origin,
        );
        // Settled-only: a merely reserved invocation never presents.
        if (
          own.state === 'reserved' ||
          own.effectBytes === null ||
          own.effectSha === null
        ) {
          throw new CustodyRefusal('stale');
        }
        const receipt = pair(own.effectBytes, own.effectSha);
        await ownerSettled(tx, locked, own, receipt);
        const effect = decodeOrRefuse(receipt, parseEffectReceipt);
        const shown = encodeOrRefuse(
          [
            ordinal,
            own.invocationId,
            own.requestSha,
            own.effectSha,
            ordinal === 1 ? 's1' : 'a1',
            effect[5],
          ],
          parsePresentation,
        );
        if (own.state === 'presented') {
          // Exact immutable replay of the saved alias tuple.
          if (
            own.presentationBytes === null ||
            own.presentationSha === null ||
            !sameBytes(pair(own.presentationBytes, own.presentationSha), shown)
          ) {
            throw new CustodyRefusal('conflict');
          }
        } else {
          // Fresh presentation mutation only while executing; no later-phase partial replay.
          requireFresh(locked, 'executing');
          const updated = await q(tx)
            .update(storyExecutionInvocation)
            .set({
              state: 'presented',
              presentationBytes: shown.bytes,
              presentationSha: shown.sha256,
            })
            .where(
              and(
                eq(storyExecutionInvocation.invocationId, own.invocationId),
                eq(storyExecutionInvocation.state, 'settled'),
              ),
            )
            .returning({ id: storyExecutionInvocation.invocationId });
          if (updated.length !== 1) throw new CustodyRefusal('conflict');
        }
        return Object.freeze({
          ordinal,
          invocationId: own.invocationId as LocalId,
          requestSha: own.requestSha as Sha256,
          effectSha: own.effectSha as Sha256,
          presentationSha: shown.sha256,
        });
      },
    );
  }

  return Object.freeze({ prepare, reserve, settle, present });
}
