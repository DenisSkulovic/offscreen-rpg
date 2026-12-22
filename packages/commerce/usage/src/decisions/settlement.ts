import type { Outcome } from '../inputs.js';
import {
  canonicalDecimal,
  MAX_BIGINT,
  microusdCeil,
  parseDecimal,
} from '../money.js';
import type { DenyReason } from '../transaction.js';
import type { AttemptState } from './attempts.js';

/*
 * What one report about a provider call does to its attempt (USG-22 to USG-28, USG-68), decided
 * from what was read. Nothing here reads or writes.
 */

export type KnownOutcome = Exclude<Outcome, { kind: 'unknown' }>;

export interface SettlingAttempt {
  readonly state: AttemptState;
  readonly amountMicrousd: bigint;
  readonly effectId: string | null;
  readonly costUsd: string | null;
  readonly costBasis: 'reported' | 'estimated' | null;
}

export const costOf = (outcome: KnownOutcome): string =>
  outcome.kind === 'charged'
    ? canonicalDecimal(parseDecimal(outcome.costUsd))
    : '0';

export const basisOf = (outcome: KnownOutcome) => outcome.basis ?? 'reported';

/** USG-23, USG-28: why this report cannot settle the attempt, if it cannot. */
function settleRefusal(
  attempt: SettlingAttempt,
  outcome: Outcome,
): DenyReason | undefined {
  if (attempt.state !== 'authorized' && attempt.state !== 'settled') {
    return 'not_authorized';
  }
  return outcome.kind === 'not_charged' && outcome.effectId === null
    ? 'evidence_required'
    : undefined;
}

export type SettlementDecision =
  | { readonly kind: 'refused'; readonly reason: DenyReason }
  /** USG-24: the reservation stays held and flagged `unknown_outcome`. */
  | {
      readonly kind: 'held';
      readonly outcome: Outcome;
      /** The identity the attempt shows from now on; null keeps the one it has. */
      readonly effectId: string | null;
    }
  /** The exact cost is booked and the unknown outcome is resolved. */
  | {
      readonly kind: 'booked';
      readonly outcome: KnownOutcome;
      readonly effectId: string | null;
      readonly costUsd: string;
      readonly costMicrousd: bigint;
      readonly costBasis: 'reported' | 'estimated';
      /** USG-68: whether the provider's record is read again. */
      readonly readAgain: boolean;
      /** USG-25: the cost is above the reservation. */
      readonly overrun: boolean;
    }
  /** USG-27: the attempt was settled before; its cost stays. */
  | {
      readonly kind: 'kept';
      /** The identity an estimated attempt learns, else null. */
      readonly learnedEffectId: string | null;
      readonly recordReport: boolean;
      /** The report contradicts a reported cost. */
      readonly amountConflict: boolean;
    };

function decideKept(
  attempt: SettlingAttempt,
  outcome: Outcome,
  effectClaimed: boolean,
): SettlementDecision {
  if (outcome.kind === 'unknown') {
    return {
      kind: 'kept',
      learnedEffectId: null,
      recordReport: false,
      amountConflict: false,
    };
  }
  const learns =
    attempt.costBasis === 'estimated' &&
    attempt.effectId === null &&
    !effectClaimed;
  const differs =
    outcome.effectId !== attempt.effectId ||
    attempt.costUsd === null ||
    costOf(outcome) !== canonicalDecimal(parseDecimal(attempt.costUsd));
  const recordReport = basisOf(outcome) === 'reported' && differs;
  return {
    kind: 'kept',
    learnedEffectId: learns ? outcome.effectId : null,
    recordReport,
    // A reported cost against an estimate is kept, not yet applied.
    amountConflict: recordReport && attempt.costBasis === 'reported',
  };
}

function decideBooked(
  attempt: SettlingAttempt,
  outcome: KnownOutcome,
): SettlementDecision {
  const costUsd = costOf(outcome);
  const costMicrousd = microusdCeil(parseDecimal(costUsd));
  if (costMicrousd > MAX_BIGINT) {
    return { kind: 'refused', reason: 'invalid_input' };
  }
  // A settlement that names no identity keeps the one already reported, unless it was
  // contradicted (USG-22).
  const effectId =
    'contradictoryEffect' in outcome
      ? null
      : (outcome.effectId ?? attempt.effectId);
  const costBasis = basisOf(outcome);
  return {
    kind: 'booked',
    outcome,
    effectId,
    costUsd,
    costMicrousd,
    costBasis,
    readAgain: costBasis === 'estimated' && effectId !== null,
    overrun: costMicrousd > attempt.amountMicrousd,
  };
}

/**
 * What the report does to the attempt. `effectClaimed`: another attempt of the provider already
 * holds the identity the report names (USG-26).
 */
export function decideSettlement(
  attempt: SettlingAttempt,
  outcome: Outcome,
  effectClaimed: boolean,
): SettlementDecision {
  const reason = settleRefusal(attempt, outcome);
  if (reason !== undefined) {
    return { kind: 'refused', reason };
  }
  if (attempt.state === 'settled') {
    return decideKept(attempt, outcome, effectClaimed);
  }
  const own = effectClaimed ? { ...outcome, effectId: null } : outcome;
  return own.kind === 'unknown'
    ? { kind: 'held', outcome: own, effectId: own.effectId ?? null }
    : decideBooked(attempt, own);
}
