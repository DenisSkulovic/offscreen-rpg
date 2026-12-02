// LIB-E1-R06 T02. Pure maximum-retained-row-shape constructors and settlement guards.
// No I/O and never consults a free-capacity counter. Unissued identities use
// maximum-size valid placeholders; real durable IDs are never generated here.
import { LibraryError } from '../server/capture.js';
import { assertProspectiveRowFits, assertRowFits, measureRowBytes, rowCap } from './row-accounting.js';

export const PLACEHOLDER_UUID = 'ffffffff-ffff-4fff-8fff-ffffffffffff';
export const PLACEHOLDER_SHA = 'f'.repeat(64);
export const MAX_INT = 2_147_483_647;
export const MAX_GENERATION = Number.MAX_SAFE_INTEGER;
export const MAX_EXECUTOR_ID_BYTES = 128;
export const MAX_OUTCOME_CODE_BYTES = 64;

/** Worst-case JSON escape expansion per input byte (control char -> \u00XX). */
export const JSON_ESCAPE_EXPANSION = 6;

/** Well-formed Unicode (no lone surrogates) and no NUL. No normalization, no truncation. */
function isWellFormedNoNul(value: string): boolean {
  if (value.includes('\u0000')) return false;
  for (let i = 0; i < value.length; i++) {
    const c = value.charCodeAt(i);
    if (c >= 0xd800 && c <= 0xdbff) {
      const d = value.charCodeAt(i + 1);
      if (!(d >= 0xdc00 && d <= 0xdfff)) return false;
      i++;
    } else if (c >= 0xdc00 && c <= 0xdfff) {
      return false;
    }
  }
  return true;
}

/** Bound the trusted executor identifier before any permit issuance. */
export function assertBoundedExecutorId(executorId: string): void {
  if (
    typeof executorId !== 'string' ||
    executorId.length === 0 ||
    Buffer.byteLength(executorId, 'utf8') > MAX_EXECUTOR_ID_BYTES ||
    !isWellFormedNoNul(executorId)
  ) {
    throw new LibraryError('limit-exceeded');
  }
}

/** Safe outcome codes are short internal literals; an oversized one is a contradiction. */
export function assertBoundedOutcomeCode(code: string): void {
  if (
    typeof code !== 'string' ||
    Buffer.byteLength(code, 'utf8') > MAX_OUTCOME_CODE_BYTES ||
    !isWellFormedNoNul(code)
  ) {
    throw new LibraryError('corrupt');
  }
}

/** Maximum retained effect slot: both attempts, longest state/disposition, max codes and refs. */
export function maxEffectSlot(input: {
  originalItemId: string;
  originalCanonical: string;
  originalDigest: string;
}): Record<string, unknown> {
  const attempt = (n: 1 | 2): Record<string, unknown> => ({
    attemptNumber: n,
    attemptId: PLACEHOLDER_UUID,
    executorId: 'x'.repeat(MAX_EXECUTOR_ID_BYTES * JSON_ESCAPE_EXPANSION),
    permitId: PLACEHOLDER_UUID,
    state: 'retired-unknown',
    outcomeCode: 'x'.repeat(MAX_OUTCOME_CODE_BYTES * JSON_ESCAPE_EXPANSION),
    confirmedRef: { documentId: PLACEHOLDER_UUID, revisionId: PLACEHOLDER_SHA, generation: MAX_GENERATION },
  });
  return {
    originalItemId: input.originalItemId,
    originalCanonical: input.originalCanonical,
    originalDigest: input.originalDigest,
    attemptCount: 2,
    attempts: [attempt(1), attempt(2)],
    disposition: 'quarantined',
  };
}

/** Maximum retained library_mutation row derived from an exact (reserved or actual) row. */
export function maxMutationRow(row: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return {
    ...row,
    status: 'quarantined',
    settledFence: MAX_INT,
    settledDigest: PLACEHOLDER_SHA,
    outcomeCode: 'x'.repeat(MAX_OUTCOME_CODE_BYTES),
    attemptCount: 2,
    permitState: [
      maxEffectSlot({
        originalItemId: String(row.invocationId),
        originalCanonical: String(row.requestCanonical),
        originalDigest: String(row.requestDigest),
      }),
    ],
  };
}

/** Maximum retained library_preparation row (both attempts, verified receipt, evidence digest). */
export function maxPreparationRow(row: Readonly<Record<string, unknown>>): Record<string, unknown> {
  const sparse = row.sparseDelta;
  const sparseMax =
    sparse !== null && typeof sparse === 'object' && !Array.isArray(sparse)
      ? { ...(sparse as Record<string, unknown>), evidenceSnapshotDigest: PLACEHOLDER_SHA }
      : sparse;
  return {
    ...row,
    status: 'quarantined',
    verifiedReceiptDigest: PLACEHOLDER_SHA,
    attemptCount: 2,
    sparseDelta: sparseMax,
    permitState: [
      maxEffectSlot({
        originalItemId: String(row.id),
        originalCanonical: String(row.requestCanonical),
        originalDigest: String(row.requestDigest),
      }),
    ],
  };
}

/** Maximum stage row (fence at maximum, longest state, pending pointer present). */
export function maxStageRow(row: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return { ...row, fence: MAX_INT, state: 'sealed', pendingInvocationId: PLACEHOLDER_UUID };
}

/** Maximum artifact-version row for exact captured metadata and placeholder confirmed revision. */
export function maxArtifactVersionRow(row: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return {
    ...row,
    documentId: row.documentId ?? PLACEHOLDER_UUID,
    revisionId: PLACEHOLDER_SHA,
    generation: BigInt(MAX_GENERATION),
  };
}

/** Maximum active-artifact pointer row. */
export function maxActiveArtifactRow(row: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return { ...row };
}

/** Pre-origin: the legal eventual retained shape must fit its cap, else refuse before any effect. */
export function precheckMaxShape(table: string, shape: Readonly<Record<string, unknown>>): number {
  return assertRowFits(table, shape);
}

/**
 * Actual settlement guard under the owning transaction. The maximum shape was proven at
 * reservation; an actual row beyond that proven bound (or a bound beyond the cap) is an integrity
 * contradiction ('corrupt', custody preserved, nothing truncated). Never refuses lawful settlement
 * for lack of unallocated capacity; consults no free-capacity counter.
 */
export function assertSettlementWithinBound(
  table: string,
  current: Readonly<Record<string, unknown>>,
  changes: Readonly<Record<string, unknown>>,
  bound: Readonly<Record<string, unknown>>,
): number {
  const actual = measureRowBytes(table, { ...current, ...changes });
  const proven = measureRowBytes(table, bound);
  if (proven > rowCap(table) || actual > proven) throw new LibraryError('corrupt');
  return assertProspectiveRowFits(table, current, changes);
}

export function assertMutationUpdate(
  current: Readonly<Record<string, unknown>>,
  changes: Readonly<Record<string, unknown>>,
): number {
  return assertSettlementWithinBound('library_mutation', current, changes, maxMutationRow(current));
}

export function assertPreparationUpdate(
  current: Readonly<Record<string, unknown>>,
  changes: Readonly<Record<string, unknown>>,
): number {
  return assertSettlementWithinBound('library_preparation', current, changes, maxPreparationRow(current));
}

// ---------------------------------------------------------------------------------------------
// LIB-E1-R06 T03. Opening/reference preparation rows, shared budget singleton and charge rows.
// ---------------------------------------------------------------------------------------------

/**
 * Per-item maximum retained slots for an opening/reference preparation. The retained input per item
 * (originalCanonical, which duplicates the encoded value already inside requestCanonical) is counted
 * exactly; both attempt records use maximum-size placeholders for unissued identities.
 */
function maxItemSlots(permitState: unknown): Record<string, unknown>[] {
  if (!Array.isArray(permitState)) throw new LibraryError('corrupt');
  return permitState.map((raw) => {
    const slot = raw as Record<string, unknown> | null;
    if (
      slot === null ||
      typeof slot !== 'object' ||
      typeof slot.originalItemId !== 'string' ||
      typeof slot.originalCanonical !== 'string' ||
      typeof slot.originalDigest !== 'string'
    ) {
      throw new LibraryError('corrupt');
    }
    return maxEffectSlot({
      originalItemId: slot.originalItemId,
      originalCanonical: slot.originalCanonical,
      originalDigest: slot.originalDigest,
    });
  });
}

/** Maximum retained library_opening_preparation row (all items, both attempts each). */
export function maxOpeningPreparationRow(row: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return {
    ...row,
    status: 'quarantined',
    verifiedPreparationDigest: PLACEHOLDER_SHA,
    attemptCount: 2,
    permitState: maxItemSlots(row.permitState),
  };
}

/** Maximum retained library_reference_preparation row (all items, both attempts each). */
export function maxReferencePreparationRow(row: Readonly<Record<string, unknown>>): Record<string, unknown> {
  return {
    ...row,
    status: 'quarantined',
    verifiedReceiptDigest: PLACEHOLDER_SHA,
    attemptCount: 2,
    permitState: maxItemSlots(row.permitState),
  };
}

/**
 * Pre-charge/pre-origin: the exact original request (including duplicated per-item encoded values)
 * must fit the complete maximum retained row. Over the cap -> 'limit-exceeded' BEFORE any charge or
 * origin. Also checks the exact reserved row itself.
 */
export function precheckOpeningPreparationRow(row: Readonly<Record<string, unknown>>): number {
  assertRowFits('library_opening_preparation', row);
  return precheckMaxShape('library_opening_preparation', maxOpeningPreparationRow(row));
}

export function precheckReferencePreparationRow(row: Readonly<Record<string, unknown>>): number {
  assertRowFits('library_reference_preparation', row);
  return precheckMaxShape('library_reference_preparation', maxReferencePreparationRow(row));
}

export function assertOpeningPreparationUpdate(
  current: Readonly<Record<string, unknown>>,
  changes: Readonly<Record<string, unknown>>,
): number {
  return assertSettlementWithinBound(
    'library_opening_preparation',
    current,
    changes,
    maxOpeningPreparationRow(current),
  );
}

export function assertReferencePreparationUpdate(
  current: Readonly<Record<string, unknown>>,
  changes: Readonly<Record<string, unknown>>,
): number {
  return assertSettlementWithinBound(
    'library_reference_preparation',
    current,
    changes,
    maxReferencePreparationRow(current),
  );
}

/** Full budget charge row (exact original binding canonical and cumulative charge columns). */
export function assertBudgetChargeRow(row: Readonly<Record<string, unknown>>): number {
  return assertRowFits('library_budget_charge', row);
}

/**
 * Full budget singleton: prospective row (locked current + exact cumulative counters). A counter
 * beyond the configured max is a different (budget) refusal made elsewhere; this only proves row fit.
 */
export function assertBudgetSingletonUpdate(
  current: Readonly<Record<string, unknown>>,
  changes: Readonly<Record<string, unknown>>,
): number {
  return assertProspectiveRowFits('library_fixture_budget', current, changes);
}
