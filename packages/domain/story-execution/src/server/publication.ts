/**
 * Publication provenance and exact historical receipt (D6-E1-11 T01; CONTRACT section 3
 * "Authoritative publication ordering", SCHEMA section 3 step 6, CONSTRUCTION 4.1).
 *
 * Private to the trusted server composition: not exported from the package index. This module
 * owns steps 1-4 of the ordering for every entrypoint, and hands the locked, fully verified
 * chain to the fresh-mutation path (T02) only when no owner receipt exists:
 *  (1) capture an authentic entrypoint: the actual native Activity origin, or a trusted Node
 *      recovery / receipt-only closure minted by `createPublication` (never a caller tag);
 *  (2) lock owner/campaign/operation (authority), the execution row, invocations ascending and
 *      the delivery; verify immutable scope, prior start reservation, permanent Run and the
 *      whole saved delivery/body/seal/result chain by rebuilding it from the saved rows;
 *  (3) `checkPublicationDisclosure` under those locks; refused disclosure is a typed refusal;
 *  (4) only then `readPublished`. A matching receipt returns the original safe tuple and the
 *      unchanged owner version with no mutation, no fresh permit and no phase/frontier check.
 *      A crossed receipt, or a claimed published state without the exact receipt, is a custody
 *      conflict. Without a receipt the receipt-only entry reports absent; the others receive
 *      the verified context for the separate fresh path. This module never mutates.
 * All failures are `CustodyRefusal` with a finite reason; no raw cause or bytes escape.
 */
import { types } from 'node:util';
import type { NodePgDatabase } from 'drizzle-orm/node-postgres';
import { asc, eq } from 'drizzle-orm';
import type { Database } from '@offscreen/db';
import {
  isLocalId,
  isNativeNamespaceId,
  isNativeRunId,
  isSha256,
} from '../contracts/identity.js';
import type { LocalId, Sha256 } from '../contracts/identity.js';
import {
  BODY_KIND,
  BODY_TAG,
  PUBLISHED_TAG,
  RESULT_TAG,
  SEAL_TAG,
  parseBody,
  parseCapture,
  parseDelivery,
  parseObservations,
  parsePresentation,
  parsePublication,
  parseResult,
  parseSeal,
  parseTerminal,
} from '../contracts/tuples.js';
import type { PresentationTuple } from '../contracts/tuples.js';
import { storyExecutionDelivery } from '../persistence/delivery.js';
import { storyExecutionInvocation } from '../persistence/invocation.js';
import type { Action, Binding, FixtureAuthorityPort, Tx } from './authority.js';
import { CodecError, decodeExact, encodeExact } from './codec.js';
import type { ExactBytes } from './codec.js';
import type {
  ExecutionPhase,
  NativeOrigin,
  PublicationReceipt,
  ResultRef,
} from './dispatch-types.js';
import { CustodyRefusal } from './errors.js';
import { casExecution, requireFresh } from './lock.js';
import type { LockedExecution, Locks } from './lock.js';
import { storyExecutionPolicies } from './policy.js';

type DeliveryRow = typeof storyExecutionDelivery.$inferSelect;
type InvocationRow = typeof storyExecutionInvocation.$inferSelect;

/** Same runtime object as Tx, viewed with this package's drizzle declarations (as lock.ts). */
type Q = NodePgDatabase<Record<string, never>>;
const q = (tx: Tx): Q => tx as unknown as Q;

declare const entryBrand: unique symbol;
/** Opaque authentic entrypoint, issued only by the `createPublication` instance that checks it. */
export type PublicationEntry = Readonly<{ readonly [entryBrand]: true }>;

/**
 * Result-bound once-use recovery permit (CONTRACT section 3). The object is only identity: the
 * authoritative token/spent state lives in a module WeakMap, so copies, JSON and SQL rows never
 * carry authority. Minted solely by the trusted `createPublication` instance after a confirmed
 * reservation COMMIT; never restored from SQL or after an unknown commit.
 */
export type PublicationPermit = Readonly<{
  operationId: LocalId;
  resultSha: Sha256;
  reservationId: LocalId;
}>;

type PermitData = { spent: boolean };

type EntryMode = 'native' | 'recovery' | 'receipt-only';
type EntryData = Readonly<{ mode: EntryMode; origin: NativeOrigin | null }>;

/** Fully verified, locked chain handed to the (separate) fresh publication path. */
export type PublicationContext = Readonly<{
  locked: LockedExecution;
  delivery: DeliveryRow;
  result: ExactBytes;
  body: ExactBytes;
  seal: ExactBytes;
  ref: ResultRef;
  mode: 'native' | 'recovery';
}>;

export type HistoricalOutcome =
  | Readonly<{ kind: 'published'; receipt: PublicationReceipt }>
  | Readonly<{ kind: 'unpublished'; context: PublicationContext | null }>;

export interface Publication {
  /** Trusted entry for the actual native `publish` Activity; origin is copied, never trusted. */
  native(origin: NativeOrigin): PublicationEntry;
  /** Trusted Node recovery closure entry (may read history; fresh mutation needs its permit). */
  readonly recovery: PublicationEntry;
  /** Trusted private read-only receipt entry; can never reach a mutation context. */
  readonly receiptOnly: PublicationEntry;
  /**
   * Steps 1-4 inside a caller-owned managed transaction. `published` is the exact original
   * receipt; `unpublished` carries the verified context (null for the receipt-only entry).
   */
  historical(
    tx: Tx,
    result: ResultRef,
    entry: PublicationEntry,
  ): Promise<HistoricalOutcome>;
  /**
   * Trusted mint of the one-use permit for a confirmed, committed publication reservation
   * (called by the reservation closure only). Not restorable; one object per reservation.
   */
  mintPermit(
    operationId: LocalId,
    resultSha: Sha256,
    reservationId: LocalId,
  ): PublicationPermit;
  /**
   * Shared fresh publication in its own `publish` transaction. Historical first (T01 ordering):
   * an exact original receipt returns unchanged with no permit/phase/frontier check. Otherwise
   * the entry's mode alone selects eligibility: native needs the live result-ready row; recovery
   * needs the current unspent result-bound permit (consumed once, before any owner write). The
   * receipt-only entry never reaches mutation. Owner write, selector, receipt and the D06
   * published/due-null update share one transaction. A failure after the permit is spent never
   * restores it; commit-unknown callers read `readReceipt` on the same trusted entry.
   */
  publish(
    result: ResultRef,
    entry: PublicationEntry,
    permit: PublicationPermit | null,
  ): Promise<PublicationReceipt>;
  /** Own transaction: the exact historical receipt, or null when none exists. Never mutates. */
  readReceipt(
    result: ResultRef,
    entry: PublicationEntry,
  ): Promise<PublicationReceipt | null>;
}

export type PublicationDeps = Readonly<{
  database: Pick<Database, 'transaction'>;
  authority: FixtureAuthorityPort;
  locks: Locks;
}>;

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

function decodeOrRefuse<T>(p: ExactBytes, parse: (v: unknown) => T | null): T {
  try {
    return decodeExact(p, parse);
  } catch (e) {
    if (e instanceof CodecError) throw new CustodyRefusal('provenance');
    throw e;
  }
}

function encodeOrRefuse<T>(
  value: unknown,
  parse: (v: unknown) => T | null,
): ExactBytes {
  try {
    const e = encodeExact(value, parse);
    return { bytes: e.bytes, sha256: e.sha256 };
  } catch (e) {
    if (e instanceof CodecError) throw new CustodyRefusal('invalid-input');
    throw e;
  }
}

/** Own data fields of a plain caller object; proxies/accessors refuse before any caller code. */
function ownFields(
  value: unknown,
  keys: readonly string[],
  reason: 'invalid-input' | 'provenance',
): Record<string, unknown> {
  if (typeof value !== 'object' || value === null || types.isProxy(value)) {
    throw new CustodyRefusal(reason);
  }
  const out: Record<string, unknown> = {};
  for (const k of keys) {
    const d = Object.getOwnPropertyDescriptor(value, k);
    if (d === undefined || !('value' in d)) throw new CustodyRefusal(reason);
    out[k] = d.value;
  }
  return out;
}

function detachResultRef(ref: unknown): ResultRef {
  const f = ownFields(
    ref,
    [
      'operationId',
      'missionId',
      'prepareSha',
      'deliveryId',
      'deliverySha',
      'bodySha',
      'sealSha',
      'resultSha',
    ],
    'invalid-input',
  );
  if (
    !isLocalId(f.operationId) ||
    !isLocalId(f.missionId) ||
    !isSha256(f.prepareSha) ||
    !isLocalId(f.deliveryId) ||
    !isSha256(f.deliverySha) ||
    !isSha256(f.bodySha) ||
    !isSha256(f.sealSha) ||
    !isSha256(f.resultSha)
  ) {
    throw new CustodyRefusal('invalid-input');
  }
  return Object.freeze({
    operationId: f.operationId,
    missionId: f.missionId,
    prepareSha: f.prepareSha,
    deliveryId: f.deliveryId,
    deliverySha: f.deliverySha,
    bodySha: f.bodySha,
    sealSha: f.sealSha,
    resultSha: f.resultSha,
  });
}

/** Detached copy of the actual origin; any missing/mistyped field is a provenance refusal. */
function detachOrigin(origin: unknown): NativeOrigin {
  const f = ownFields(
    origin,
    [
      'namespaceId',
      'namespaceName',
      'workflowId',
      'runId',
      'workflowType',
      'activityId',
      'activityType',
      'isLocal',
    ],
    'provenance',
  );
  if (
    !isNativeNamespaceId(f.namespaceId) ||
    typeof f.namespaceName !== 'string' ||
    typeof f.workflowId !== 'string' ||
    !isNativeRunId(f.runId) ||
    typeof f.workflowType !== 'string' ||
    typeof f.activityId !== 'string' ||
    typeof f.activityType !== 'string' ||
    typeof f.isLocal !== 'boolean'
  ) {
    throw new CustodyRefusal('provenance');
  }
  return Object.freeze({
    namespaceId: f.namespaceId,
    namespaceName: f.namespaceName,
    workflowId: f.workflowId,
    runId: f.runId,
    workflowType: f.workflowType,
    activityId: f.activityId,
    activityType: f.activityType,
    isLocal: f.isLocal,
  });
}

function publicationBytes(binding: Binding, resultSha: Sha256): ExactBytes {
  const s = binding.scope;
  return encodeOrRefuse(
    [
      PUBLISHED_TAG,
      s.operationId,
      s.missionId,
      resultSha,
      s.reservedSceneId,
      binding.baseSequence + 1,
    ],
    parsePublication,
  );
}

export function createPublication(deps: PublicationDeps): Publication {
  const { database, authority, locks } = deps;
  const entries = new WeakMap<object, EntryData>();
  const permits = new WeakMap<object, PermitData>();

  function mint(data: EntryData): PublicationEntry {
    const entry = Object.freeze({});
    entries.set(entry, data);
    return entry as PublicationEntry;
  }

  const recovery = mint({ mode: 'recovery', origin: null });
  const receiptOnly = mint({ mode: 'receipt-only', origin: null });

  function native(origin: NativeOrigin): PublicationEntry {
    return mint({ mode: 'native', origin: detachOrigin(origin) });
  }

  function entryData(entry: PublicationEntry): EntryData {
    const data =
      typeof entry === 'object' && entry !== null
        ? entries.get(entry)
        : undefined;
    if (data === undefined) throw new CustodyRefusal('provenance');
    return data;
  }

  /** Steps 1-2 lock part: authentic origin against the locked row, including prior reservation. */
  async function lockFor(
    tx: Tx,
    ref: ResultRef,
    data: EntryData,
  ): Promise<LockedExecution> {
    const opRef = { operationId: ref.operationId, missionId: ref.missionId };
    if (data.mode === 'native') {
      return locks.lockNative(
        tx,
        opRef,
        'publish',
        data.origin as NativeOrigin,
        'publish',
      );
    }
    const action: Action =
      data.mode === 'receipt-only' ? 'publication-receipt' : 'publish';
    const locked = await locks.lockExecution(tx, ref.operationId, action);
    const { row } = locked;
    if (row.missionId !== ref.missionId) {
      throw new CustodyRefusal('provenance');
    }
    if (row.runId === null) throw new CustodyRefusal('stale');
    const reserved =
      row.startCount >= 1 &&
      row.startCount <= 3 &&
      row.reservationId !== null &&
      row.reservedAt !== null;
    if (!reserved) throw new CustodyRefusal('unreserved-native');
    return locked;
  }

  /** Rebuild the expected body/seal/result from the saved completed delivery and compare. */
  async function loadChain(
    tx: Tx,
    locked: LockedExecution,
    ref: ResultRef,
  ): Promise<{
    delivery: DeliveryRow;
    result: ExactBytes;
    body: ExactBytes;
    seal: ExactBytes;
  }> {
    const { row } = locked;
    const claimed = row.phase === 'published';
    // A claimed-published state with an incomplete chain is custody conflict, not "stale".
    const missing = (): CustodyRefusal =>
      new CustodyRefusal(claimed ? 'conflict' : 'stale');
    if (
      row.runId === null ||
      row.prepareBytes === null ||
      row.prepareSha === null
    ) {
      throw missing();
    }
    if (row.prepareSha !== ref.prepareSha) throw new CustodyRefusal('conflict');
    const invocations = await q(tx)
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
    if (saved.length === 0) throw missing();
    if (saved.length !== 1) throw new CustodyRefusal('conflict');
    const d = saved[0] as DeliveryRow;
    if (
      d.deliveryId !== ref.deliveryId ||
      d.deliverySha !== ref.deliverySha ||
      d.operationId !== row.operationId ||
      d.missionId !== row.missionId ||
      d.runId !== row.runId ||
      d.prepareSha !== row.prepareSha ||
      d.status !== 'completed'
    ) {
      throw new CustodyRefusal('conflict');
    }
    if (
      d.bodyBytes === null ||
      d.bodySha === null ||
      d.sealBytes === null ||
      d.sealSha === null ||
      d.resultBytes === null ||
      d.resultSha === null
    ) {
      throw missing();
    }
    const dt = decodeOrRefuse(
      pair(d.deliveryBytes, d.deliverySha),
      parseDelivery,
    );
    const terminal = decodeOrRefuse(
      pair(d.terminalBytes, d.terminalSha),
      parseTerminal,
    );
    const obs = decodeOrRefuse(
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
      obs[4].length !== 2 ||
      invocations.length !== 2
    ) {
      throw new CustodyRefusal('conflict');
    }
    const presentations: PresentationTuple[] = [];
    for (let i = 0; i < 2; i += 1) {
      const inv = invocations[i] as InvocationRow;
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
    const stage = invocations[1] as InvocationRow;
    const body = encodeOrRefuse(
      [
        BODY_TAG,
        dt[1],
        d.deliveryId as LocalId,
        d.deliverySha as Sha256,
        candidate,
        [presentations[0], presentations[1]],
      ],
      parseBody,
    );
    const seal = encodeOrRefuse(
      [SEAL_TAG, dt[1], body.sha256, stage.ownerReceiptId, 1],
      parseSeal,
    );
    const result = encodeOrRefuse(
      [
        RESULT_TAG,
        dt[1],
        row.runId,
        d.deliveryId,
        d.deliverySha,
        BODY_KIND,
        body.sha256,
        seal.sha256,
      ],
      parseResult,
    );
    if (
      !sameBytes(pair(d.bodyBytes, d.bodySha), body) ||
      !sameBytes(pair(d.sealBytes, d.sealSha), seal) ||
      !sameBytes(pair(d.resultBytes, d.resultSha), result) ||
      ref.bodySha !== body.sha256 ||
      ref.sealSha !== seal.sha256 ||
      ref.resultSha !== result.sha256
    ) {
      throw new CustodyRefusal('conflict');
    }
    return { delivery: d, result, body, seal };
  }

  async function historical(
    tx: Tx,
    resultIn: ResultRef,
    entry: PublicationEntry,
  ): Promise<HistoricalOutcome> {
    // (1) authentic origin first, from a detached ref and the module-minted entry only.
    const data = entryData(entry);
    const ref = detachResultRef(resultIn);
    // (2) locks and full chain verification (native origin matched even if already published).
    const locked = await lockFor(tx, ref, data);
    const chain = await loadChain(tx, locked, ref);
    const { binding, row } = locked;
    // (3) current disclosure under the same owner locks, before any receipt is read.
    if ((await authority.checkPublicationDisclosure(tx, binding)) !== true) {
      throw new CustodyRefusal('disclosure');
    }
    // (4) only now the exact owner-published receipt.
    const stored = await authority.readPublished(tx, binding);
    if (stored === null) {
      if (row.phase === 'published' || binding.phase === 'published') {
        throw new CustodyRefusal('conflict');
      }
      if (data.mode === 'receipt-only') {
        return Object.freeze({ kind: 'unpublished', context: null });
      }
      return Object.freeze({
        kind: 'unpublished',
        context: Object.freeze({
          locked,
          delivery: chain.delivery,
          result: chain.result,
          body: chain.body,
          seal: chain.seal,
          ref,
          mode: data.mode,
        }),
      });
    }
    const expected = publicationBytes(binding, chain.result.sha256);
    if (
      typeof stored !== 'object' ||
      !(stored.bytes instanceof Uint8Array) ||
      !sameBytes(stored, expected) ||
      row.phase !== 'published' ||
      binding.phase !== 'published' ||
      !Number.isSafeInteger(binding.version)
    ) {
      throw new CustodyRefusal('conflict');
    }
    const publication = decodeOrRefuse(expected, parsePublication);
    return Object.freeze({
      kind: 'published',
      receipt: Object.freeze({ publication, version: binding.version }),
    });
  }

  async function readReceipt(
    result: ResultRef,
    entry: PublicationEntry,
  ): Promise<PublicationReceipt | null> {
    entryData(entry);
    const ref = detachResultRef(result);
    return database.transaction(
      storyExecutionPolicies.publish,
      async (tx): Promise<PublicationReceipt | null> => {
        const out = await historical(tx, ref, entry);
        return out.kind === 'published' ? out.receipt : null;
      },
    );
  }

  function mintPermit(
    operationId: LocalId,
    resultSha: Sha256,
    reservationId: LocalId,
  ): PublicationPermit {
    if (
      !isLocalId(operationId) ||
      !isSha256(resultSha) ||
      !isLocalId(reservationId)
    ) {
      throw new CustodyRefusal('invalid-input');
    }
    const permit: PublicationPermit = Object.freeze({
      operationId,
      resultSha,
      reservationId,
    });
    permits.set(permit, { spent: false });
    return permit;
  }

  /**
   * Recovery eligibility under the locks: current confirmed result-bound permit, same current
   * reservation token inside the one-time publication window, permitted held/uncertain/
   * result-ready state with the matching owner disposition. Marks the permit spent last, so any
   * refusal before this point leaves it usable and any later failure never restores it.
   */
  function spendRecoveryPermit(
    ctx: PublicationContext,
    permit: PublicationPermit | null,
  ): void {
    const { row, binding, nowMs } = ctx.locked;
    const state =
      permit !== null && typeof permit === 'object'
        ? permits.get(permit)
        : undefined;
    if (
      permit === null ||
      state === undefined ||
      state.spent ||
      permit.operationId !== row.operationId ||
      permit.resultSha !== ctx.ref.resultSha ||
      row.pubReservationId === null ||
      permit.reservationId !== row.pubReservationId ||
      row.pubCount < 1 ||
      row.pubCount > 3 ||
      row.pubReservedAt === null ||
      row.pubUntil === null ||
      nowMs >= row.pubUntil.getTime()
    ) {
      throw new CustodyRefusal('permit-invalid');
    }
    if (!binding.active) throw new CustodyRefusal('authority-revoked');
    const ownerPhase = row.phase === 'result-ready' ? 'running' : row.phase;
    if (
      (row.phase !== 'result-ready' &&
        row.phase !== 'held' &&
        row.phase !== 'uncertain') ||
      binding.phase !== ownerPhase ||
      row.runId === null
    ) {
      throw new CustodyRefusal('stale');
    }
    state.spent = true;
  }

  async function publish(
    resultIn: ResultRef,
    entry: PublicationEntry,
    permit: PublicationPermit | null,
  ): Promise<PublicationReceipt> {
    const data = entryData(entry);
    if (data.mode === 'receipt-only') throw new CustodyRefusal('provenance');
    const ref = detachResultRef(resultIn);
    return database.transaction(
      storyExecutionPolicies.publish,
      async (tx): Promise<PublicationReceipt> => {
        const out = await historical(tx, ref, entry);
        if (out.kind === 'published') return out.receipt;
        const ctx = out.context;
        if (ctx === null) throw new CustodyRefusal('provenance');
        // Fresh mutation eligibility; the entry mode alone selects it.
        if (ctx.mode === 'native') {
          requireFresh(ctx.locked, 'result-ready');
        } else {
          spendRecoveryPermit(ctx, permit);
        }
        const { binding, row } = ctx.locked;
        const expected = publicationBytes(binding, ctx.result.sha256);
        // Owner INSERT/selector/receipt; any throw rolls back everything in this tx.
        const written = await authority.publish(
          tx,
          binding,
          ctx.result,
          ctx.body,
          ctx.seal,
        );
        if (
          typeof written !== 'object' ||
          written === null ||
          !(written.bytes instanceof Uint8Array) ||
          !sameBytes(written, expected)
        ) {
          throw new CustodyRefusal('conflict');
        }
        // D06 published/due-null in the same transaction; reason is absent when published.
        await casExecution(
          tx,
          ctx.locked,
          { phase: row.phase as ExecutionPhase },
          { phase: 'published', reason: null, dueAt: null },
        );
        // Original owner version, re-read under the same locks (never inferred).
        const after = await authority.lock(
          tx,
          row.operationId as LocalId,
          'publication-receipt',
        );
        if (after === null || after.phase !== 'published') {
          throw new CustodyRefusal('conflict');
        }
        const stored = await authority.readPublished(tx, after);
        if (
          stored === null ||
          !(stored.bytes instanceof Uint8Array) ||
          !sameBytes(stored, expected) ||
          !Number.isSafeInteger(after.version)
        ) {
          throw new CustodyRefusal('conflict');
        }
        return Object.freeze({
          publication: decodeOrRefuse(expected, parsePublication),
          version: after.version,
        });
      },
    );
  }

  return Object.freeze({
    native,
    recovery,
    receiptOnly,
    historical,
    mintPermit,
    publish,
    readReceipt,
  });
}
