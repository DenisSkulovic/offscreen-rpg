/**
 * Terminal and observation delivery freeze (CONTRACT sections 2-3 Terminal/Observations/Delivery;
 * SCHEMA section 3 step 5; CONSTRUCTION 2.1 classification and 2.2 replay table). D6-E1-10 T01
 * owns only `freezeTerminal`: from the exact prepared ref and the ordered presentation prefix
 * the Workflow actually received, persist one immutable delivery (terminal, observations and
 * delivery tuples) and advance the private phase in the same transaction.
 *
 * Completed: exactly two exact ordered presented receipts, stage fence 1, no pending effect;
 * executing -> sealing, no owner mark. Classified non-success (denied, failed, limit-reached,
 * uncertain): a verified presented prefix of 0..2, executing -> held/rejected/uncertain with the
 * exact owner mark, never a body, seal or result. A matching saved delivery is replayed without
 * any new delivery, under live authority (the narrow own non-success exception applies only to
 * that retained disposition). Locks: owner -> campaign -> operation (authority), execution,
 * invocations ascending ordinal, delivery, owner effects. No network under SQL locks.
 *
 * D6-E1-10 T02 adds `buildBody`, `seal` and `saveResult`: completed-only, strictly monotonic
 * body -> seal -> result over the same delivery row. Each step rebuilds its exact expected
 * bytes from the saved terminal/observations/delivery tuples (never caller data). A matching
 * saved step is replayed (same ref, no mutation) before any fresh phase gate, but only under
 * live authority in sealing/result-ready; only the missing next step writes, in `sealing`.
 * The owner seal is invoked once; saveResult alone advances sealing -> result-ready.
 */
import { randomUUID } from 'node:crypto';
import { types } from 'node:util';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { and, asc, eq, isNull } from 'drizzle-orm';
import type { Database } from '@offscreen/db';
import { isLocalId, isNativeRunId, isSha256 } from '../contracts/identity.js';
import type { LocalId, Sha256 } from '../contracts/identity.js';
import {
  BODY_KIND,
  BODY_TAG,
  RESULT_TAG,
  SEAL_TAG,
  CAPABILITY_READ,
  CAPABILITY_STAGE,
  DELIVERY_TAG,
  INVOKE_TAG,
  OBSERVATIONS_TAG,
  PREPARE_TAG,
  RECIPE,
  TERMINAL_TAG,
  parseBody,
  parseCapture,
  parseDelivery,
  parseEffectReceipt,
  parseInvocationRequest,
  parseObservations,
  parsePresentation,
  parsePreparation,
  parseResult,
  parseSeal,
  parseTerminal,
} from '../contracts/tuples.js';
import type {
  BodyTuple,
  CandidateTuple,
  CaptureTuple,
  DeliveryTuple,
  InvocationOrdinal,
  ObservationsTuple,
  PresentationTuple,
  TerminalStatus,
  TerminalTuple,
} from '../contracts/tuples.js';
import { storyExecutionDelivery } from '../persistence/delivery.js';
import { storyExecutionInvocation } from '../persistence/invocation.js';
import type { FixtureAuthorityPort, Reason, Tx } from './authority.js';
import { CodecError, decodeExact, encodeExact } from './codec.js';
import type { ExactBytes } from './codec.js';
import type {
  BodyRef,
  DeliveryRef,
  ExecutionPhase,
  NativeOrigin,
  PreparedRef,
  PresentedRef,
  ResultRef,
  SealRef,
} from './dispatch-types.js';
import { CustodyRefusal } from './errors.js';
import {
  casExecution,
  requireFreezeReplayLive,
  requireFresh,
  requireLive,
} from './lock.js';
import type { ExecutionRow, LockedExecution, Locks } from './lock.js';
import { storyExecutionPolicies } from './policy.js';

export interface Delivery {
  /**
   * Freeze (or replay) the exact terminal delivery for `prepared` from the ordered presented
   * refs the Workflow actually received. `status` is `completed` or an explicit classified
   * non-success; there is no terminal from generic uncertainty.
   */
  freezeTerminal(
    prepared: PreparedRef,
    presented: readonly PresentedRef[],
    status: TerminalStatus,
    origin: NativeOrigin,
  ): Promise<DeliveryRef>;
  /** Persist (or replay) the exact body rebuilt from the saved completed delivery. */
  buildBody(delivery: DeliveryRef, origin: NativeOrigin): Promise<BodyRef>;
  /** Owner seal once over the exact saved body; persist (or replay) the exact seal. */
  seal(body: BodyRef, origin: NativeOrigin): Promise<SealRef>;
  /** Persist (or replay) the exact result and advance sealing -> result-ready. */
  saveResult(seal: SealRef, origin: NativeOrigin): Promise<ResultRef>;
}

export type DeliveryDeps = Readonly<{
  database: Pick<Database, 'transaction'>;
  authority: FixtureAuthorityPort;
  locks: Locks;
}>;

type InvocationRow = typeof storyExecutionInvocation.$inferSelect;
type DeliveryRow = typeof storyExecutionDelivery.$inferSelect;

/** Same runtime object as Tx, viewed with this package's drizzle declarations (as lock.ts). */
type Q = NodePgDatabase<Record<string, never>>;
const q = (tx: Tx): Q => tx as unknown as Q;

const encoder = new TextEncoder();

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

function sameRawBytes(a: Uint8Array, b: Uint8Array): boolean {
  return a.length === b.length && a.every((x, i) => x === b[i]);
}

function decodeOrRefuse<T>(p: ExactBytes, parse: (v: unknown) => T | null): T {
  try {
    return decodeExact(p, parse);
  } catch (e) {
    if (e instanceof CodecError) throw new CustodyRefusal('provenance');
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

/** Detached ordered prefix: array of 0..2 refs, ordinals exactly 1..n. */
function detachPrefix(value: unknown): readonly PresentedRef[] {
  if (!Array.isArray(value) || types.isProxy(value) || value.length > 2) {
    throw new CustodyRefusal('invalid-input');
  }
  const out: PresentedRef[] = [];
  for (let i = 0; i < value.length; i += 1) {
    const d = Object.getOwnPropertyDescriptor(value, String(i));
    if (d === undefined || !('value' in d)) {
      throw new CustodyRefusal('invalid-input');
    }
    const ref = detachPresented(d.value);
    if (ref.ordinal !== i + 1) throw new CustodyRefusal('invalid-input');
    out.push(ref);
  }
  return Object.freeze(out);
}

function isStatus(v: unknown): v is TerminalStatus {
  return (
    v === 'completed' ||
    v === 'denied' ||
    v === 'failed' ||
    v === 'limit-reached' ||
    v === 'uncertain'
  );
}

/**
 * Freeze disposition of a classified non-success (CONTRACT 3 status matrix; CONSTRUCTION 2.1):
 * denied/limit-reached -> held, failed (invalid-result) -> rejected, uncertain -> uncertain.
 * Reasons are the finite set: invalid-result for the three no-result dispositions,
 * effect-unsettled for explicit owner uncertainty.
 */
function dispositionFor(status: Exclude<TerminalStatus, 'completed'>): {
  phase: 'held' | 'rejected' | 'uncertain';
  reason: Reason;
} {
  switch (status) {
    case 'denied':
    case 'limit-reached':
      return { phase: 'held', reason: 'invalid-result' };
    case 'failed':
      return { phase: 'rejected', reason: 'invalid-result' };
    case 'uncertain':
      return { phase: 'uncertain', reason: 'effect-unsettled' };
  }
}

/** Exact preparation tuple recomputed from the locked capture. */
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

/** Everything the frozen tuples derive from, verified against locked rows and owner receipts. */
type Verified = Readonly<{
  capture: CaptureTuple;
  presentations: readonly PresentationTuple[];
  /** [readValueSha, stageValueSha] only when both are presented. */
  values: readonly [Sha256, Sha256] | null;
}>;

type ChainKey = 'bodySha' | 'sealSha' | 'resultSha';

/** Detached chain ref: the delivery fields plus exactly the listed later digests. */
function detachChainRef(
  ref: unknown,
  extra: readonly ChainKey[],
): Record<string, string> {
  const keys = [
    'operationId',
    'missionId',
    'prepareSha',
    'deliveryId',
    'deliverySha',
    ...extra,
  ];
  const f = ownFields(ref, keys);
  for (const k of keys) {
    const ok =
      k === 'operationId' || k === 'missionId' || k === 'deliveryId'
        ? isLocalId(f[k])
        : isSha256(f[k]);
    if (!ok) throw new CustodyRefusal('invalid-input');
  }
  return f as Record<string, string>;
}

/** Everything the body/seal/result steps derive from, verified against saved rows. */
type Chain = Readonly<{
  locked: LockedExecution;
  d: DeliveryRow;
  body: ExactBytes;
  seal: ExactBytes;
  result: ExactBytes;
  deliveryRef: DeliveryRef;
}>;

export function createDelivery(deps: DeliveryDeps): Delivery {
  const { database, authority, locks } = deps;

  /**
   * Verify the exact ordered prefix against the retained invocation rows (which are the only
   * persistence of presentation) and the owner's own settled rows. The Workflow-returned refs
   * must equal the persisted presentations one-to-one; a database row alone is not a Workflow
   * observation, and a presented row that the Workflow never received is a crossed prefix.
   */
  async function verifyPrefix(
    tx: Tx,
    locked: LockedExecution,
    rows: readonly InvocationRow[],
    refs: readonly PresentedRef[],
    status: TerminalStatus,
  ): Promise<Verified> {
    const { row, binding } = locked;
    if (status === 'completed' && refs.length !== 2) {
      throw new CustodyRefusal('stale');
    }
    const presentedRows = rows.filter((r) => r.state === 'presented');
    if (presentedRows.length !== refs.length) {
      throw new CustodyRefusal('conflict');
    }
    // Success: no pending effect at all, exactly the two presented rows.
    if (status === 'completed' && rows.length !== 2) {
      throw new CustodyRefusal('conflict');
    }
    const capture = decodeOrRefuse(
      pair(row.capture, row.captureSha),
      parseCapture,
    );
    const presentations: PresentationTuple[] = [];
    const valueShas: Sha256[] = [];
    for (let i = 0; i < refs.length; i += 1) {
      const ref = refs[i] as PresentedRef;
      const ordinal = (i + 1) as InvocationOrdinal;
      const inv = rows.find((r) => r.ordinal === ordinal);
      if (
        inv === undefined ||
        inv.state !== 'presented' ||
        inv.effectBytes === null ||
        inv.effectSha === null ||
        inv.presentationBytes === null ||
        inv.presentationSha === null
      ) {
        throw new CustodyRefusal('stale');
      }
      // The Workflow-returned ref must be exactly what D06 persisted for this ordinal.
      if (
        ref.ordinal !== ordinal ||
        ref.invocationId !== inv.invocationId ||
        ref.requestSha !== inv.requestSha ||
        ref.effectSha !== inv.effectSha ||
        ref.presentationSha !== inv.presentationSha
      ) {
        throw new CustodyRefusal('conflict');
      }
      const request = expectedRequest(row, ordinal);
      if (
        inv.operationId !== row.operationId ||
        inv.missionId !== row.missionId ||
        inv.runId !== row.runId ||
        inv.activityId !== `fixture.${ordinal === 1 ? 'read' : 'stage'}.v1` ||
        inv.capability !==
          (ordinal === 1 ? CAPABILITY_READ : CAPABILITY_STAGE) ||
        !sameBytes(pair(inv.requestBytes, inv.requestSha), request)
      ) {
        throw new CustodyRefusal('conflict');
      }
      const receipt = pair(inv.effectBytes, inv.effectSha);
      const presentation = pair(inv.presentationBytes, inv.presentationSha);
      const effect = decodeOrRefuse(receipt, parseEffectReceipt);
      const shown = decodeOrRefuse(presentation, parsePresentation);
      if (
        effect[1] !== inv.invocationId ||
        effect[2] !== inv.requestSha ||
        effect[3] !== (ordinal === 1 ? 'read' : 'stage') ||
        effect[4] !== inv.ownerReceiptId ||
        shown[0] !== ordinal ||
        shown[1] !== inv.invocationId ||
        shown[2] !== inv.requestSha ||
        shown[3] !== inv.effectSha ||
        shown[5] !== effect[5]
      ) {
        throw new CustodyRefusal('conflict');
      }
      // Owner's own settled row: receipt bytes and fixed value hash.
      const owner = await authority.readEffect(
        tx,
        binding,
        inv.invocationId as LocalId,
      );
      if (
        owner === null ||
        !sameBytes(owner.receipt, receipt) ||
        owner.value.sha256 !== effect[5]
      ) {
        throw new CustodyRefusal('conflict');
      }
      // Fixed recipe values: read ["fixture.read-value.v1",viewId,baseSequence], stage
      // ["fixture.stage-value.v1",operationId,readValueSha].
      const expectedValue = encoder.encode(
        JSON.stringify(
          ordinal === 1
            ? ['fixture.read-value.v1', capture[5], capture[3]]
            : ['fixture.stage-value.v1', row.operationId, valueShas[0]],
        ),
      );
      if (!sameRawBytes(owner.value.bytes, expectedValue)) {
        throw new CustodyRefusal('conflict');
      }
      valueShas.push(effect[5]);
      presentations.push(shown);
    }
    const values =
      valueShas.length === 2
        ? ([valueShas[0] as Sha256, valueShas[1] as Sha256] as const)
        : null;
    return Object.freeze({ capture, presentations, values });
  }

  /** Exact terminal/observations/delivery bytes derived from verified inputs. */
  function buildTuples(
    row: ExecutionRow,
    verified: Verified,
    status: TerminalStatus,
    deliveryId: LocalId,
  ): Readonly<{
    terminal: ExactBytes;
    observations: ExactBytes;
    delivery: ExactBytes;
  }> {
    const { capture, presentations, values } = verified;
    let candidate: CandidateTuple | null = null;
    if (status === 'completed') {
      if (values === null) throw new CustodyRefusal('stale');
      candidate = [
        'Fixture scene',
        `${capture[2] === 'opening' ? 'Opening ' : 'Continuation '}${values[0]} ${values[1]}`,
        'Continue',
      ];
    }
    const prepareSha = row.prepareSha as Sha256;
    const terminal = encodeOrRefuse(
      [TERMINAL_TAG, prepareSha, status, candidate],
      parseTerminal,
    );
    const observations = encodeOrRefuse(
      [
        OBSERVATIONS_TAG,
        capture[1],
        prepareSha,
        presentations.length === 2 ? 1 : 0,
        presentations,
      ],
      parseObservations,
    );
    const delivery = encodeOrRefuse(
      [
        DELIVERY_TAG,
        capture[1],
        row.runId,
        deliveryId,
        prepareSha,
        terminal.sha256,
        observations.sha256,
      ],
      parseDelivery,
    );
    const out = (e: { bytes: Uint8Array; sha256: Sha256 }): ExactBytes => ({
      bytes: e.bytes,
      sha256: e.sha256,
    });
    return Object.freeze({
      terminal: out(terminal),
      observations: out(observations),
      delivery: out(delivery),
    });
  }

  function ref(row: ExecutionRow, d: DeliveryRow): DeliveryRef {
    return Object.freeze({
      operationId: row.operationId as LocalId,
      missionId: row.missionId as LocalId,
      prepareSha: row.prepareSha as Sha256,
      deliveryId: d.deliveryId as LocalId,
      deliverySha: d.deliverySha as Sha256,
    });
  }

  async function freezeTerminal(
    preparedIn: PreparedRef,
    presentedIn: readonly PresentedRef[],
    statusIn: TerminalStatus,
    origin: NativeOrigin,
  ): Promise<DeliveryRef> {
    const prepared = detachPrepared(preparedIn);
    const refs = detachPrefix(presentedIn);
    if (!isStatus(statusIn)) throw new CustodyRefusal('invalid-input');
    const status: TerminalStatus = statusIn;
    if (typeof origin !== 'object' || origin === null) {
      throw new CustodyRefusal('provenance');
    }
    if (status === 'completed' && refs.length !== 2) {
      throw new CustodyRefusal('invalid-input');
    }
    return database.transaction(
      storyExecutionPolicies.deliver,
      async (tx): Promise<DeliveryRef> => {
        const locked = await locks.lockNative(
          tx,
          { operationId: prepared.operationId, missionId: prepared.missionId },
          'freeze-delivery',
          origin,
          'freezeTerminal',
        );
        const { row } = locked;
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
        // Invocation rows ascending ordinal, then the delivery row, before owner effects.
        const rows = await q(tx)
          .select()
          .from(storyExecutionInvocation)
          .where(eq(storyExecutionInvocation.operationId, row.operationId))
          .orderBy(asc(storyExecutionInvocation.ordinal))
          .for('update');
        const saved = await q(tx)
          .select()
          .from(storyExecutionDelivery)
          .where(eq(storyExecutionDelivery.operationId, row.operationId))
          .for('update');
        if (saved.length > 1) throw new CustodyRefusal('conflict');
        const existing = saved[0];

        if (existing !== undefined) {
          return replay(tx, locked, rows, refs, status, existing);
        }
        return fresh(tx, locked, rows, refs, status);
      },
    );
  }

  /** Exact retained delivery: no new delivery, no mutation, live authority required. */
  async function replay(
    tx: Tx,
    locked: LockedExecution,
    rows: readonly InvocationRow[],
    refs: readonly PresentedRef[],
    status: TerminalStatus,
    d: DeliveryRow,
  ): Promise<DeliveryRef> {
    const { row } = locked;
    if (d.status !== status) throw new CustodyRefusal('conflict');
    if (status === 'completed') {
      // Own transition to sealing/result-ready; owner stays running; live authority.
      requireLive(locked);
      const phase: ExecutionPhase = row.phase as ExecutionPhase;
      if (phase !== 'sealing' && phase !== 'result-ready') {
        throw new CustodyRefusal('conflict');
      }
    } else {
      // Narrow own non-success exception: retained held/rejected/uncertain from this freeze.
      requireFreezeReplayLive(locked, status);
      const want = dispositionFor(status);
      if (row.phase !== want.phase || row.reason !== want.reason) {
        throw new CustodyRefusal('conflict');
      }
    }
    if (
      d.operationId !== row.operationId ||
      d.missionId !== row.missionId ||
      d.runId !== row.runId ||
      d.prepareSha !== row.prepareSha
    ) {
      throw new CustodyRefusal('conflict');
    }
    const verified = await verifyPrefix(tx, locked, rows, refs, status);
    const expected = buildTuples(
      row,
      verified,
      status,
      d.deliveryId as LocalId,
    );
    if (
      !sameBytes(pair(d.terminalBytes, d.terminalSha), expected.terminal) ||
      !sameBytes(
        pair(d.observationBytes, d.observationSha),
        expected.observations,
      ) ||
      !sameBytes(pair(d.deliveryBytes, d.deliverySha), expected.delivery)
    ) {
      throw new CustodyRefusal('conflict');
    }
    // Saved tuples round-trip their own parsers and carry the permanent exact Run.
    const tuple = decodeOrRefuse(
      pair(d.deliveryBytes, d.deliverySha),
      parseDelivery,
    );
    if (!isNativeRunId(tuple[2]) || tuple[2] !== row.runId) {
      throw new CustodyRefusal('conflict');
    }
    decodeOrRefuse(pair(d.terminalBytes, d.terminalSha), parseTerminal);
    decodeOrRefuse(
      pair(d.observationBytes, d.observationSha),
      parseObservations,
    );
    return ref(row, d);
  }

  /** Fresh freeze: executing only; completed -> sealing, non-success -> classified disposition. */
  async function fresh(
    tx: Tx,
    locked: LockedExecution,
    rows: readonly InvocationRow[],
    refs: readonly PresentedRef[],
    status: TerminalStatus,
  ): Promise<DeliveryRef> {
    requireFresh(locked, 'executing');
    const { row, binding } = locked;
    const verified = await verifyPrefix(tx, locked, rows, refs, status);
    const deliveryId = randomUUID() as LocalId;
    const t = buildTuples(row, verified, status, deliveryId);
    const inserted = await q(tx)
      .insert(storyExecutionDelivery)
      .values({
        deliveryId,
        operationId: row.operationId,
        missionId: row.missionId,
        runId: row.runId as string,
        prepareSha: row.prepareSha as string,
        status,
        terminalBytes: t.terminal.bytes,
        terminalSha: t.terminal.sha256,
        observationBytes: t.observations.bytes,
        observationSha: t.observations.sha256,
        deliveryBytes: t.delivery.bytes,
        deliverySha: t.delivery.sha256,
      })
      .returning();
    const d = inserted[0];
    if (inserted.length !== 1 || d === undefined) {
      throw new CustodyRefusal('conflict');
    }
    if (status === 'completed') {
      await casExecution(
        tx,
        locked,
        { phase: 'executing' },
        { phase: 'sealing' },
      );
    } else {
      const want = dispositionFor(status);
      // Exact owner mark first (legal running -> held/rejected/uncertain edge), then the row.
      await authority.mark(tx, binding, {
        scope: binding.scope,
        captureSha: row.captureSha as Sha256,
        kind: want.phase,
        reason: want.reason,
      });
      await casExecution(
        tx,
        locked,
        { phase: 'executing' },
        { phase: want.phase, reason: want.reason },
      );
    }
    return ref(row, d);
  }

  /**
   * Lock native + invocations ascending + delivery, then rebuild the exact expected
   * body/seal/result from the saved completed delivery. Saved later steps must equal the
   * expected bytes or refuse; nothing here mutates or reads caller-supplied content.
   */
  async function loadChain(
    tx: Tx,
    f: Record<string, string>,
    action: 'body' | 'seal' | 'result',
    activity: 'buildBody' | 'seal' | 'saveResult',
    origin: NativeOrigin,
  ): Promise<Chain> {
    const locked = await locks.lockNative(
      tx,
      {
        operationId: f.operationId as LocalId,
        missionId: f.missionId as LocalId,
      },
      action,
      origin,
      activity,
    );
    const { row } = locked;
    if (
      row.prepareBytes === null ||
      row.prepareSha === null ||
      row.runId === null
    ) {
      throw new CustodyRefusal('stale');
    }
    if (
      row.prepareSha !== f.prepareSha ||
      !sameBytes(
        pair(row.prepareBytes, row.prepareSha),
        expectedPreparation(row),
      )
    ) {
      throw new CustodyRefusal('conflict');
    }
    const rows = await q(tx)
      .select()
      .from(storyExecutionInvocation)
      .where(eq(storyExecutionInvocation.operationId, row.operationId))
      .orderBy(asc(storyExecutionInvocation.ordinal))
      .for('update');
    const saved = await q(tx)
      .select()
      .from(storyExecutionDelivery)
      .where(eq(storyExecutionDelivery.operationId, row.operationId))
      .for('update');
    if (saved.length === 0) throw new CustodyRefusal('stale');
    const d = saved[0] as DeliveryRow;
    if (saved.length !== 1) throw new CustodyRefusal('conflict');
    if (
      d.deliveryId !== f.deliveryId ||
      d.deliverySha !== f.deliverySha ||
      d.operationId !== row.operationId ||
      d.missionId !== row.missionId ||
      d.runId !== row.runId ||
      d.prepareSha !== row.prepareSha ||
      d.status !== 'completed'
    ) {
      throw new CustodyRefusal('conflict');
    }
    // Saved delivery tuples and their cross digests.
    const dt: DeliveryTuple = decodeOrRefuse(
      pair(d.deliveryBytes, d.deliverySha),
      parseDelivery,
    );
    const terminal: TerminalTuple = decodeOrRefuse(
      pair(d.terminalBytes, d.terminalSha),
      parseTerminal,
    );
    const obs: ObservationsTuple = decodeOrRefuse(
      pair(d.observationBytes, d.observationSha),
      parseObservations,
    );
    const capture = decodeOrRefuse(
      pair(row.capture, row.captureSha),
      parseCapture,
    );
    const candidate = terminal[3];
    if (
      dt[2] !== row.runId ||
      dt[3] !== d.deliveryId ||
      dt[4] !== row.prepareSha ||
      dt[5] !== d.terminalSha ||
      dt[6] !== d.observationSha ||
      JSON.stringify(dt[1]) !== JSON.stringify(capture[1]) ||
      JSON.stringify(obs[1]) !== JSON.stringify(capture[1]) ||
      terminal[1] !== row.prepareSha ||
      obs[2] !== row.prepareSha ||
      terminal[2] !== 'completed' ||
      candidate === null ||
      obs[3] !== 1 ||
      obs[4].length !== 2
    ) {
      throw new CustodyRefusal('conflict');
    }
    // Success: exactly the two presented rows, no pending effect, matching saved presentations.
    if (rows.length !== 2) throw new CustodyRefusal('conflict');
    const presentations: PresentationTuple[] = [];
    for (let i = 0; i < 2; i += 1) {
      const inv = rows[i] as InvocationRow;
      const shown = obs[4][i] as PresentationTuple;
      if (
        inv.ordinal !== i + 1 ||
        inv.state !== 'presented' ||
        inv.presentationBytes === null ||
        inv.presentationSha === null ||
        shown[0] !== i + 1 ||
        shown[1] !== inv.invocationId ||
        !sameBytes(
          pair(inv.presentationBytes, inv.presentationSha),
          encodeOrRefuse(shown, parsePresentation),
        )
      ) {
        throw new CustodyRefusal('conflict');
      }
      presentations.push(shown);
    }
    const stage = rows[1] as InvocationRow;
    const bodyT = encodeOrRefuse(
      [
        BODY_TAG,
        dt[1],
        d.deliveryId as LocalId,
        d.deliverySha as Sha256,
        candidate,
        [
          presentations[0] as PresentationTuple,
          presentations[1] as PresentationTuple,
        ],
      ] satisfies BodyTuple,
      parseBody,
    );
    const sealT = encodeOrRefuse(
      [SEAL_TAG, dt[1], bodyT.sha256, stage.ownerReceiptId, 1],
      parseSeal,
    );
    const resultT = encodeOrRefuse(
      [
        RESULT_TAG,
        dt[1],
        row.runId,
        d.deliveryId,
        d.deliverySha,
        BODY_KIND,
        bodyT.sha256,
        sealT.sha256,
      ],
      parseResult,
    );
    const out = (e: { bytes: Uint8Array; sha256: Sha256 }): ExactBytes => ({
      bytes: e.bytes,
      sha256: e.sha256,
    });
    const chain: Chain = Object.freeze({
      locked,
      d,
      body: out(bodyT),
      seal: out(sealT),
      result: out(resultT),
      deliveryRef: ref(row, d),
    });
    // Any saved later step must be exactly the expected bytes (pairs are CHECKed all-or-none).
    if (
      d.bodyBytes !== null &&
      d.bodySha !== null &&
      !sameBytes(pair(d.bodyBytes, d.bodySha), chain.body)
    ) {
      throw new CustodyRefusal('conflict');
    }
    if (
      d.sealBytes !== null &&
      d.sealSha !== null &&
      !sameBytes(pair(d.sealBytes, d.sealSha), chain.seal)
    ) {
      throw new CustodyRefusal('conflict');
    }
    if (
      d.resultBytes !== null &&
      d.resultSha !== null &&
      !sameBytes(pair(d.resultBytes, d.resultSha), chain.result)
    ) {
      throw new CustodyRefusal('conflict');
    }
    // Caller's ref must name exactly the expected later digests it carries.
    if (
      (f.bodySha !== undefined && f.bodySha !== chain.body.sha256) ||
      (f.sealSha !== undefined && f.sealSha !== chain.seal.sha256)
    ) {
      throw new CustodyRefusal('conflict');
    }
    return chain;
  }

  /** Replay gate for a saved step: live authority, and phase sealing (no result) or result-ready. */
  function requireReplayPhase(chain: Chain): void {
    requireLive(chain.locked);
    const phase = chain.locked.row.phase as ExecutionPhase;
    const hasResult = chain.d.resultBytes !== null;
    if (!(
      (phase === 'sealing' && !hasResult) ||
      (phase === 'result-ready' && hasResult)
    )) {
      throw new CustodyRefusal('conflict');
    }
  }

  function checkOrigin(origin: NativeOrigin): void {
    if (typeof origin !== 'object' || origin === null) {
      throw new CustodyRefusal('provenance');
    }
  }

  async function buildBody(
    deliveryIn: DeliveryRef,
    origin: NativeOrigin,
  ): Promise<BodyRef> {
    const f = detachChainRef(deliveryIn, []);
    checkOrigin(origin);
    return database.transaction(
      storyExecutionPolicies.body,
      async (tx): Promise<BodyRef> => {
        const chain = await loadChain(tx, f, 'body', 'buildBody', origin);
        const { d, locked } = chain;
        if (d.bodyBytes !== null) {
          requireReplayPhase(chain);
        } else {
          requireFresh(locked, 'sealing');
          if (d.sealBytes !== null || d.resultBytes !== null) {
            throw new CustodyRefusal('conflict');
          }
          const updated = await q(tx)
            .update(storyExecutionDelivery)
            .set({ bodyBytes: chain.body.bytes, bodySha: chain.body.sha256 })
            .where(
              and(
                eq(storyExecutionDelivery.deliveryId, d.deliveryId),
                isNull(storyExecutionDelivery.bodyBytes),
              ),
            )
            .returning({ id: storyExecutionDelivery.deliveryId });
          if (updated.length !== 1) throw new CustodyRefusal('conflict');
        }
        return Object.freeze({
          ...chain.deliveryRef,
          bodySha: chain.body.sha256,
        });
      },
    );
  }

  async function seal(bodyIn: BodyRef, origin: NativeOrigin): Promise<SealRef> {
    const f = detachChainRef(bodyIn, ['bodySha']);
    checkOrigin(origin);
    return database.transaction(
      storyExecutionPolicies.seal,
      async (tx): Promise<SealRef> => {
        const chain = await loadChain(tx, f, 'seal', 'seal', origin);
        const { d, locked } = chain;
        // The body step must be complete and exact before any seal.
        if (d.bodyBytes === null) throw new CustodyRefusal('stale');
        if (d.sealBytes !== null) {
          requireReplayPhase(chain);
          // Owner replays its original seal bytes; they must equal the saved pair.
          const owner = await authority.seal(tx, locked.binding, chain.body);
          if (!sameBytes(owner, chain.seal)) {
            throw new CustodyRefusal('conflict');
          }
        } else {
          requireFresh(locked, 'sealing');
          if (d.resultBytes !== null) throw new CustodyRefusal('conflict');
          const owner = await authority.seal(tx, locked.binding, chain.body);
          if (!sameBytes(owner, chain.seal)) {
            throw new CustodyRefusal('conflict');
          }
          const updated = await q(tx)
            .update(storyExecutionDelivery)
            .set({ sealBytes: chain.seal.bytes, sealSha: chain.seal.sha256 })
            .where(
              and(
                eq(storyExecutionDelivery.deliveryId, d.deliveryId),
                isNull(storyExecutionDelivery.sealBytes),
              ),
            )
            .returning({ id: storyExecutionDelivery.deliveryId });
          if (updated.length !== 1) throw new CustodyRefusal('conflict');
        }
        return Object.freeze({
          ...chain.deliveryRef,
          bodySha: chain.body.sha256,
          sealSha: chain.seal.sha256,
        });
      },
    );
  }

  async function saveResult(
    sealIn: SealRef,
    origin: NativeOrigin,
  ): Promise<ResultRef> {
    const f = detachChainRef(sealIn, ['bodySha', 'sealSha']);
    checkOrigin(origin);
    return database.transaction(
      storyExecutionPolicies.result,
      async (tx): Promise<ResultRef> => {
        const chain = await loadChain(tx, f, 'result', 'saveResult', origin);
        const { d, locked } = chain;
        if (d.bodyBytes === null || d.sealBytes === null) {
          throw new CustodyRefusal('stale');
        }
        if (d.resultBytes !== null) {
          // Lost response after result-ready: same ref, no further mutation.
          requireReplayPhase(chain);
        } else {
          requireFresh(locked, 'sealing');
          const inserted = await q(tx)
            .update(storyExecutionDelivery)
            .set({
              resultBytes: chain.result.bytes,
              resultSha: chain.result.sha256,
            })
            .where(
              and(
                eq(storyExecutionDelivery.deliveryId, d.deliveryId),
                isNull(storyExecutionDelivery.resultBytes),
              ),
            )
            .returning({ id: storyExecutionDelivery.deliveryId });
          if (inserted.length !== 1) throw new CustodyRefusal('conflict');
          await casExecution(
            tx,
            locked,
            { phase: 'sealing' },
            { phase: 'result-ready' },
          );
        }
        return Object.freeze({
          ...chain.deliveryRef,
          bodySha: chain.body.sha256,
          sealSha: chain.seal.sha256,
          resultSha: chain.result.sha256,
        });
      },
    );
  }

  return Object.freeze({ freezeTerminal, buildBody, seal, saveResult });
}
