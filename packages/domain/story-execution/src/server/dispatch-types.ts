/**
 * Shared dispatch/native ABI types and the snapshot book (CONSTRUCTION sections 3, 3.1).
 * No DB access. The book is the only issuer of snapshot capability.
 */
import type { ManagedNotice } from '@offscreen/outbox/managed-relay';
import type {
  LocalId,
  NativeNamespaceId,
  NativeRunId,
  Sha256,
} from '../contracts/identity.js';
import type { NativeRouteTuple } from '../contracts/tuples.js';
import type { PublicationTuple } from '../contracts/tuples.js';
import type { ExactBytes, Reason, Scope } from './authority.js';
import { CustodyRefusal } from './errors.js';

export type NativeRoute = NativeRouteTuple;
export type ExecutionPhase =
  | 'dispatching'
  | 'parked'
  | 'executing'
  | 'sealing'
  | 'result-ready'
  | 'held'
  | 'uncertain'
  | 'published'
  | 'rejected';

export const ACTIVITY_NAMES = [
  'gate',
  'prepare',
  'read',
  'stage',
  'freezeTerminal',
  'buildBody',
  'seal',
  'saveResult',
  'publish',
] as const;
export type ActivityName = (typeof ACTIVITY_NAMES)[number];

export type HostRoute = Readonly<{
  namespaceId: NativeNamespaceId;
  namespaceName: string;
  bundleSha: Sha256;
}>;

export type NativeOrigin = Readonly<{
  namespaceId: NativeNamespaceId;
  namespaceName: string;
  workflowId: string;
  runId: NativeRunId;
  workflowType: string;
  activityId: string;
  activityType: string;
  isLocal: boolean;
}>;

export type OpRef = Readonly<{ operationId: LocalId; missionId: LocalId }>;
export type PreparedRef = OpRef & Readonly<{ prepareSha: Sha256 }>;
export type PresentedRef = Readonly<{
  ordinal: 1 | 2;
  invocationId: LocalId;
  requestSha: Sha256;
  effectSha: Sha256;
  presentationSha: Sha256;
}>;
export type DeliveryRef = PreparedRef &
  Readonly<{ deliveryId: LocalId; deliverySha: Sha256 }>;
export type BodyRef = DeliveryRef & Readonly<{ bodySha: Sha256 }>;
export type SealRef = BodyRef & Readonly<{ sealSha: Sha256 }>;
export type ResultRef = SealRef & Readonly<{ resultSha: Sha256 }>;
/** Safe tuple only. */
export type PublicationReceipt = Readonly<{
  publication: PublicationTuple;
  version: number;
}>;

export type DispatchSnapshot = Readonly<{
  scope: Scope;
  captureSha: Sha256;
  route: NativeRoute;
  start: ExactBytes;
  version: number;
  count: number;
  reservationId: LocalId | null;
  reservedAtMs: number | null;
  positiveSeen: boolean;
  candidateRunId: NativeRunId | null;
  runId: NativeRunId | null;
  phase: ExecutionPhase;
  reason: Reason | null;
  dbNowMs: number;
  createdAtMs: number;
  startUntilMs: number;
  bindUntilMs: number;
  nextStartAtMs: number | null;
  boundAtMs: number | null;
  executeUntilMs: number | null;
  observeUntilMs: number | null;
  terminalSeenAtMs: number | null;
  dueAtMs: number | null;
}>;

export type Discovery =
  | { kind: 'absent' }
  | { kind: 'unavailable' }
  | { kind: 'positive'; candidateRunId: NativeRunId | null };
export type Verification =
  | { kind: 'unavailable' }
  | { kind: 'mismatch'; candidateRunId: NativeRunId | null }
  | { kind: 'running' | 'terminal'; runId: NativeRunId };
export type Observation =
  | {
      snapshot: DispatchSnapshot;
      kind: 'discover' | 'start';
      evidence: Discovery;
    }
  | { snapshot: DispatchSnapshot; kind: 'verify'; evidence: Verification };
export type Handoff =
  { kind: 'bound'; runId: NativeRunId } | { kind: 'parked'; reason: Reason };
export type Negative = Readonly<{ snapshot: DispatchSnapshot }>;
export type Observed =
  | { kind: 'negative'; negative: Negative }
  | { kind: 'verify'; snapshot: DispatchSnapshot }
  | { kind: 'wait'; snapshot: DispatchSnapshot }
  | { kind: 'handoff'; snapshot: DispatchSnapshot; handoff: Handoff }
  | { kind: 'stale' };
export type SendOutcome =
  { kind: 'not-sent' } | { kind: 'observed'; observation: Observation };
export interface StartPermit {
  readonly snapshot: DispatchSnapshot;
  consume(
    send: (s: DispatchSnapshot, budgetMs: number) => Promise<Observation>,
  ): Promise<SendOutcome>;
}
export type Reservation =
  | { kind: 'reserved'; permit: StartPermit }
  | { kind: 'wait'; snapshot: DispatchSnapshot }
  | { kind: 'stale' };
export interface Dispatch {
  claim(): Promise<ManagedNotice | null>;
  initialize(notice: ManagedNotice): Promise<DispatchSnapshot>;
  snapshot(operationId: LocalId): Promise<DispatchSnapshot | null>;
  recordObservation(observation: Observation): Promise<Observed>;
  reserveStart(negative: Negative, notice: ManagedNotice): Promise<Reservation>;
  parkExpired(snapshot: DispatchSnapshot): Promise<Observed>;
  handoff(snapshot: DispatchSnapshot): Promise<Handoff | null>;
  acknowledge(
    snapshot: DispatchSnapshot,
    notice: ManagedNotice,
  ): Promise<'acknowledged' | 'stale' | 'not-handed-off'>;
  defer(notice: ManagedNotice, delayMs: number): Promise<'deferred' | 'stale'>;
}

// ---- snapshot book -------------------------------------------------------------------------

function copyBytes(b: ExactBytes): ExactBytes {
  return Object.freeze({ bytes: Uint8Array.from(b.bytes), sha256: b.sha256 });
}

function sameBytes(a: ExactBytes, b: ExactBytes): boolean {
  if (a.sha256 !== b.sha256 || a.bytes.length !== b.bytes.length) return false;
  for (let i = 0; i < a.bytes.length; i += 1) {
    if (a.bytes[i] !== b.bytes[i]) return false;
  }
  return true;
}

const SCOPE_KEYS = [
  'ownerId',
  'campaignId',
  'operationId',
  'missionId',
  'reservedSceneId',
] as const;
const SCALAR_KEYS = [
  'captureSha',
  'version',
  'count',
  'reservationId',
  'reservedAtMs',
  'positiveSeen',
  'candidateRunId',
  'runId',
  'phase',
  'reason',
  'dbNowMs',
  'createdAtMs',
  'startUntilMs',
  'bindUntilMs',
  'nextStartAtMs',
  'boundAtMs',
  'executeUntilMs',
  'observeUntilMs',
  'terminalSeenAtMs',
  'dueAtMs',
] as const;

/** Detached frozen deep copy of exactly the known fields; foreign/missing shape refuses. */
function detach(s: DispatchSnapshot): DispatchSnapshot {
  if (typeof s !== 'object' || s === null)
    throw new CustodyRefusal('invalid-input');
  const src = s as Record<string, unknown>;
  const scopeSrc = src.scope as Record<string, unknown> | null;
  const startSrc = src.start as ExactBytes | null;
  const routeSrc = src.route as readonly unknown[] | null;
  if (
    typeof scopeSrc !== 'object' ||
    scopeSrc === null ||
    typeof startSrc !== 'object' ||
    startSrc === null ||
    !(startSrc.bytes instanceof Uint8Array) ||
    !Array.isArray(routeSrc)
  ) {
    throw new CustodyRefusal('invalid-input');
  }
  const out: Record<string, unknown> = {};
  const scope: Record<string, unknown> = {};
  for (const k of SCOPE_KEYS) scope[k] = scopeSrc[k];
  out.scope = Object.freeze(scope);
  for (const k of SCALAR_KEYS) out[k] = src[k];
  out.route = Object.freeze([...routeSrc]);
  out.start = copyBytes(startSrc);
  return Object.freeze(out) as unknown as DispatchSnapshot;
}

function same(a: DispatchSnapshot, b: DispatchSnapshot): boolean {
  for (const k of SCOPE_KEYS) if (a.scope?.[k] !== b.scope?.[k]) return false;
  for (const k of SCALAR_KEYS) if (a[k] !== b[k]) return false;
  if (!Array.isArray(a.route) || a.route.length !== b.route.length)
    return false;
  for (let i = 0; i < b.route.length; i += 1) {
    if (a.route[i] !== b.route[i]) return false;
  }
  if (
    typeof a.start !== 'object' ||
    a.start === null ||
    !(a.start.bytes instanceof Uint8Array)
  ) {
    return false;
  }
  return sameBytes(a.start, b.start);
}

export interface SnapshotBook {
  issue(s: DispatchSnapshot): DispatchSnapshot;
  read(s: DispatchSnapshot): DispatchSnapshot | null;
  markSend(s: DispatchSnapshot): void;
  isSend(s: DispatchSnapshot): boolean;
}

export function createSnapshotBook(): SnapshotBook {
  const originals = new WeakMap<object, DispatchSnapshot>();
  const sent = new WeakSet<object>();

  function lookup(s: DispatchSnapshot): DispatchSnapshot | null {
    if (typeof s !== 'object' || s === null) return null;
    const original = originals.get(s);
    if (original === undefined) return null;
    return same(s, original) ? original : null;
  }

  return {
    issue(s) {
      const issued = detach(s);
      originals.set(issued, detach(issued));
      return issued;
    },
    read(s) {
      const original = lookup(s);
      return original === null ? null : detach(original);
    },
    markSend(s) {
      const original = lookup(s);
      if (original === null) throw new CustodyRefusal('permit-invalid');
      if (original.count < 1 || original.reservationId === null) {
        throw new CustodyRefusal('permit-invalid');
      }
      if (sent.has(s)) throw new CustodyRefusal('conflict');
      sent.add(s);
    },
    isSend(s) {
      return lookup(s) !== null && sent.has(s);
    },
  };
}
