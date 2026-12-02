// Pure strict public operation receipt, private-row projection and monotonic comparison.
// Data only: grants no authority. No Node, DOM, database or package imports.
import { isInt31, isSequence, isUuidV4, utf8Length, type UUID } from './identity.js';

export type ReceiptKind = 'opening' | 'decision';
export type HeldReason =
  | 'authority-revoked'
  | 'capacity'
  | 'deadline'
  | 'preparation-unavailable'
  | 'execution-unavailable'
  | 'publication-unavailable';
export type UncertainReason = 'effect-unsettled' | 'custody-conflict' | 'observation-unavailable';
export type RejectedReason =
  | 'invalid-result'
  | 'unsupported-input'
  | 'authority-denied'
  | 'execution-rejected';
export interface SceneRef {
  readonly sceneId: UUID;
  readonly sequence: number;
}
export interface ReceiptIdentity {
  readonly clientOperationId: UUID;
  readonly kind: ReceiptKind;
  readonly campaignId: UUID;
  readonly version: number;
}
export type OperationReceiptV1 = ReceiptIdentity &
  (
    | { readonly state: 'preparing' | 'admitted' | 'running'; readonly reason: null; readonly result: null }
    | { readonly state: 'held'; readonly reason: HeldReason; readonly result: null }
    | { readonly state: 'uncertain'; readonly reason: UncertainReason; readonly result: null }
    | { readonly state: 'rejected'; readonly reason: RejectedReason; readonly result: null }
    | { readonly state: 'published'; readonly reason: null; readonly result: SceneRef }
  );

/** Attempt outcome: an unknown attempt is never a durable receipt. */
export type RefusalCode =
  | 'invalid-command'
  | 'not-found'
  | 'key-conflict'
  | 'stale-choice'
  | 'not-eligible'
  | 'capacity';
export type AttemptOutcome =
  | { readonly outcome: 'recorded'; readonly receipt: OperationReceiptV1 }
  | { readonly outcome: 'refused'; readonly code: RefusalCode }
  | { readonly outcome: 'unknown' };

/** Detached structural value of a typed validated private operation row (portable, no DB type). */
export interface ReceiptRowInput {
  readonly clientKey: string;
  readonly kind: string;
  readonly reservedCampaignId: string;
  readonly version: number;
  readonly phase: string;
  readonly obstruction: string | null;
  readonly reason: string | null;
  readonly publishedSceneId: string | null;
  readonly publishedSequence: number | null;
}

/** What an observer already knows about the target operation. */
export interface ReceiptExpectation {
  readonly clientOperationId: UUID;
  readonly kind: ReceiptKind;
  /** Known campaign, or null/undefined when not yet bound. */
  readonly campaignId?: UUID | null;
  /** Expected published sequence (opening 1, decision base+1) when known. */
  readonly sequence?: number | null;
}

export type ReceiptComparison = 'accepted' | 'stale' | 'inconsistent';

/** Compact receipt cap in UTF-8 bytes. */
export const RECEIPT_MAX_BYTES = 1024;

const HELD: readonly string[] = [
  'authority-revoked',
  'capacity',
  'deadline',
  'preparation-unavailable',
  'execution-unavailable',
  'publication-unavailable',
];
const UNCERTAIN: readonly string[] = ['effect-unsettled', 'custody-conflict', 'observation-unavailable'];
const REJECTED: readonly string[] = [
  'invalid-result',
  'unsupported-input',
  'authority-denied',
  'execution-rejected',
];

function record(value: unknown, keys: readonly string[]): Record<string, unknown> | null {
  if (typeof value !== 'object' || value === null || Array.isArray(value)) return null;
  const proto = Object.getPrototypeOf(value) as unknown;
  if (proto !== Object.prototype && proto !== null) return null;
  if (Object.getOwnPropertySymbols(value).length !== 0) return null;
  const names = Object.getOwnPropertyNames(value);
  if (names.length !== keys.length) return null;
  const out: Record<string, unknown> = {};
  for (const name of names) {
    if (!keys.includes(name)) return null;
    const desc = Object.getOwnPropertyDescriptor(value, name);
    if (desc === undefined || !desc.enumerable || !('value' in desc)) return null;
    out[name] = desc.value as unknown;
  }
  return out;
}

const isVersion = (v: unknown): v is number => isInt31(v) && v >= 1;

/** Strict public receipt; returns a fresh detached copy or null. */
export function parseReceipt(input: unknown): OperationReceiptV1 | null {
  const r = record(input, ['clientOperationId', 'kind', 'campaignId', 'version', 'state', 'reason', 'result']);
  if (r === null) return null;
  const { clientOperationId, kind, campaignId, version, state, reason, result } = r;
  if (!isUuidV4(clientOperationId) || !isUuidV4(campaignId) || !isVersion(version)) return null;
  if (kind !== 'opening' && kind !== 'decision') return null;
  const id = { clientOperationId, kind, campaignId, version } as const;
  let out: OperationReceiptV1;
  switch (state) {
    case 'preparing':
      if (kind !== 'opening') return null;
    // falls through
    case 'admitted':
    case 'running':
      if (reason !== null || result !== null) return null;
      out = { ...id, state, reason: null, result: null };
      break;
    case 'held':
    case 'uncertain':
    case 'rejected': {
      const allowed = state === 'held' ? HELD : state === 'uncertain' ? UNCERTAIN : REJECTED;
      if (typeof reason !== 'string' || !allowed.includes(reason) || result !== null) return null;
      out = { ...id, state, reason, result: null } as OperationReceiptV1;
      break;
    }
    case 'published': {
      const s = record(result, ['sceneId', 'sequence']);
      if (reason !== null || s === null) return null;
      if (!isUuidV4(s.sceneId) || !isSequence(s.sequence)) return null;
      if (kind === 'opening' ? s.sequence !== 1 : s.sequence < 2) return null;
      out = { ...id, state, reason: null, result: { sceneId: s.sceneId, sequence: s.sequence } };
      break;
    }
    default:
      return null;
  }
  return utf8Length(JSON.stringify(out)) <= RECEIPT_MAX_BYTES ? out : null;
}

/**
 * Project a validated private row to the public receipt. Only named fields are read; private
 * identifiers are never copied. Obstruction wins over phase; result-ready shows as running.
 */
export function projectReceipt(row: ReceiptRowInput): OperationReceiptV1 | null {
  if (typeof row !== 'object' || row === null) return null;
  const base = {
    clientOperationId: row.clientKey,
    kind: row.kind,
    campaignId: row.reservedCampaignId,
    version: row.version,
  };
  let state: string;
  let reason: string | null = null;
  let result: SceneRef | null = null;
  if (row.phase === 'published') {
    if (row.obstruction !== null || row.reason !== null) return null;
    if (row.publishedSceneId === null || row.publishedSequence === null) return null;
    state = 'published';
    result = { sceneId: row.publishedSceneId, sequence: row.publishedSequence };
  } else if (row.phase === 'rejected') {
    if (row.obstruction !== null) return null;
    state = 'rejected';
    reason = row.reason;
  } else if (row.obstruction !== null) {
    if (row.obstruction !== 'held' && row.obstruction !== 'uncertain') return null;
    state = row.obstruction;
    reason = row.reason;
  } else if (row.reason !== null) {
    return null;
  } else if (row.phase === 'opening-preparing') {
    state = 'preparing';
  } else if (row.phase === 'admitted') {
    state = 'admitted';
  } else if (row.phase === 'running' || row.phase === 'result-ready') {
    state = 'running';
  } else {
    return null;
  }
  return parseReceipt({ ...base, state, reason, result });
}

/**
 * Observer comparison of a next receipt with the prior accepted one and what is expected.
 * accepted: apply (also an identical replay); stale: lower version, discard; inconsistent: reject.
 */
export function compareReceipt(
  prior: unknown,
  next: unknown,
  expected: ReceiptExpectation,
): ReceiptComparison {
  const n = parseReceipt(next);
  if (n === null) return 'inconsistent';
  if (!isUuidV4(expected.clientOperationId)) return 'inconsistent';
  if (n.clientOperationId !== expected.clientOperationId || n.kind !== expected.kind) return 'inconsistent';
  if (expected.campaignId != null && n.campaignId !== expected.campaignId) return 'inconsistent';
  if (n.result !== null && expected.sequence != null && n.result.sequence !== expected.sequence) {
    return 'inconsistent';
  }
  if (prior === null || prior === undefined) return 'accepted';
  const p = parseReceipt(prior);
  if (p === null) return 'inconsistent';
  if (
    p.clientOperationId !== n.clientOperationId ||
    p.kind !== n.kind ||
    p.campaignId !== n.campaignId
  ) {
    return 'inconsistent';
  }
  if (n.version < p.version) return 'stale';
  const terminal = p.state === 'published' || p.state === 'rejected';
  if (n.version === p.version || terminal) {
    return JSON.stringify(n) === JSON.stringify(p) ? 'accepted' : 'inconsistent';
  }
  return 'accepted';
}
