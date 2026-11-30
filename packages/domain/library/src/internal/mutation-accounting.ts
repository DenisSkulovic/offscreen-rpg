// LIB-E1-R03 T03. Pure retained-mutation accounting. No I/O; the workbench
// feeds it rows read under the stage lock. Every retained receipt row (any
// status, any mutation kind including discard) occupies one of the 32
// reservation slots and its original Markdown body bytes stay counted against
// the cumulative 1 MiB budget. There are no refunds. This covers the
// library_mutation table only; all-table logical-row accounting is held (R06).
import { LibraryError } from '../server/capture.js';

export const MAX_STAGE_MUTATIONS = 32;
export const MAX_STAGE_BODY_BYTES = 1024 * 1024;

export type RetainedMutationRow = Readonly<{
  invocationId: string;
  requestCanonical: string;
  status: string;
}>;

const BODY_KINDS = new Set([
  'create-scratch',
  'revise-scratch',
  'create-candidate',
  'revise-member',
  'revise-candidate',
]);

/** Original Markdown body bytes (UTF-8) of a persisted canonical request. */
export function bodyBytesFromCanonical(canonical: string): number {
  let tuple: unknown;
  try {
    tuple = JSON.parse(canonical);
  } catch {
    throw new LibraryError('corrupt');
  }
  if (!Array.isArray(tuple) || tuple.length < 6 || !Array.isArray(tuple[5])) {
    throw new LibraryError('corrupt');
  }
  const operation = tuple[5] as unknown[];
  const kind = operation[0];
  if (kind === 'discard') {
    return 0;
  }
  if (typeof kind !== 'string' || !BODY_KINDS.has(kind)) {
    throw new LibraryError('corrupt');
  }
  const body = operation[operation.length - 1];
  if (typeof body !== 'string') {
    throw new LibraryError('corrupt');
  }
  return Buffer.byteLength(body, 'utf8');
}

/**
 * Refuses (limit-exceeded) before any insert when admitting a NEW distinct
 * invocation would exceed 32 retained receipts or the 1 MiB cumulative body
 * budget. An exact retained key consumes no new slot and is never refused
 * here (the caller already compared canonical bytes for replay/conflict).
 */
export function assertRetainedMutationAccounting(
  retained: readonly RetainedMutationRow[],
  invocationId: string,
  proposedCanonical: string,
): void {
  if (retained.some((row) => row.invocationId === invocationId)) {
    return;
  }
  if (retained.length >= MAX_STAGE_MUTATIONS) {
    throw new LibraryError('limit-exceeded');
  }
  let total = bodyBytesFromCanonical(proposedCanonical);
  for (const row of retained) {
    total += bodyBytesFromCanonical(row.requestCanonical);
  }
  if (total > MAX_STAGE_BODY_BYTES) {
    throw new LibraryError('limit-exceeded');
  }
}

/**
 * A different new invocation must refuse while unresolved custody remains.
 * Inspects the pending pointer AND its matching receipt row; a quarantined
 * (or any non-terminal) matching row keeps custody even if status is not
 * 'pending'. A dangling pointer is corruption.
 */
export function assertNoUnresolvedCustody(
  pendingInvocationId: string | null,
  retained: readonly RetainedMutationRow[],
  invocationId: string,
): void {
  if (pendingInvocationId !== null) {
    const matching = retained.find((row) => row.invocationId === pendingInvocationId);
    if (matching === undefined) {
      throw new LibraryError('corrupt');
    }
    if (pendingInvocationId !== invocationId) {
      throw new LibraryError('busy');
    }
  }
  for (const row of retained) {
    if (
      row.invocationId !== invocationId &&
      (row.status === 'pending' || row.status === 'quarantined')
    ) {
      throw new LibraryError('busy');
    }
  }
}

export type AbandonEligibilityInput = Readonly<{
  receiptStatus: string;
  operationPhase: string;
  stageState: string;
  stagePendingInvocationId: string | null;
  originalId: string;
  keyDigest: string;
  storedDigest: string;
  /** sha256 hex recomputed from the stored canonical request bytes. */
  canonicalDigest: string;
}>;

/**
 * LIB-E1-R03R T02. Pure abandonment eligibility. Only an exact retained
 * unresolved receipt (pending or quarantined) under a terminated operation may
 * be abandoned. Abandonment does not prove the remote effect was cancelled or
 * that an earlier holder process stopped.
 */
export function decideAbandonEligibility(
  input: AbandonEligibilityInput,
): 'allow' | 'conflict' | 'not-eligible' {
  if (
    input.keyDigest !== input.storedDigest ||
    input.canonicalDigest !== input.storedDigest
  ) {
    return 'conflict';
  }
  if (input.receiptStatus !== 'pending' && input.receiptStatus !== 'quarantined') {
    return 'not-eligible';
  }
  if (input.operationPhase !== 'terminated' || input.stageState !== 'open') {
    return 'not-eligible';
  }
  if (input.stagePendingInvocationId !== input.originalId) {
    return 'not-eligible';
  }
  return 'allow';
}
