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
 * What one report about a provider call does to its attempt (USG-22 to USG-28, USG-68, USG-74),
 * decided from what was read. Nothing here reads or writes.
 */

export type KnownOutcome = Exclude<Outcome, { kind: 'unknown' }>;

export interface SettlingAttempt {
  readonly state: AttemptState;
  readonly amountMicrousd: bigint;
  readonly effectId: string | null;
  readonly costUsd: string | null;
  readonly costMicrousd: bigint | null;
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

export type EstimatedAttempt = Pick<
  SettlingAttempt,
  'state' | 'costUsd' | 'costMicrousd' | 'costBasis'
>;

export type CorrectionDecision =
  | { readonly kind: 'refused'; readonly reason: DenyReason }
  /** The cost was reported before and stays: the same one, or another. */
  | { readonly kind: 'existing' | 'conflict' }
  | {
      readonly kind: 'corrected';
      readonly costUsd: string;
      readonly costMicrousd: bigint;
      /** What the totals move by; negative when the estimate was too high. */
      readonly deltaMicrousd: bigint;
    };

/** USG-74: what the cost the provider reported does to the attempt. */
export function decideCorrection(
  attempt: EstimatedAttempt,
  reportedUsd: string,
): CorrectionDecision {
  if (
    attempt.state !== 'settled' ||
    attempt.costUsd === null ||
    attempt.costMicrousd === null
  ) {
    return { kind: 'refused', reason: 'not_settled' };
  }
  const reported = parseDecimal(reportedUsd);
  const costUsd = canonicalDecimal(reported);
  if (attempt.costBasis === 'reported') {
    const same = costUsd === canonicalDecimal(parseDecimal(attempt.costUsd));
    return { kind: same ? 'existing' : 'conflict' };
  }
  const costMicrousd = microusdCeil(reported);
  return costMicrousd > MAX_BIGINT
    ? { kind: 'refused', reason: 'invalid_input' }
    : {
        kind: 'corrected',
        costUsd,
        costMicrousd,
        deltaMicrousd: costMicrousd - attempt.costMicrousd,
      };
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
  /** USG-27, USG-74: the report is the exact cost of an estimated attempt. */
  | (Extract<CorrectionDecision, { kind: 'corrected' }> & {
      readonly outcome: KnownOutcome;
      readonly effectId: string | null;
    })
  /** USG-27: the attempt was settled before; its cost stays. */
  | {
      readonly kind: 'kept';
      /** The identity an estimated attempt learns, else null. */
      readonly learnedEffectId: string | null;
      readonly recordReport: boolean;
      /** The report contradicts a reported cost. */
      readonly amountConflict: boolean;
    };

/** USG-27: a reported result corrects the estimate and names the effect it lacks. */
function decideReported(
  attempt: SettlingAttempt,
  outcome: KnownOutcome,
): SettlementDecision {
  const decided = decideCorrection(attempt, costOf(outcome));
  if (decided.kind === 'refused') {
    return decided;
  }
  if (decided.kind !== 'corrected') {
    throw new Error('the attempt is not an estimate');
  }
  return {
    ...decided,
    outcome,
    effectId: attempt.effectId ?? outcome.effectId,
  };
}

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
  const unnamed = attempt.effectId === null;
  const otherEffect =
    outcome.effectId !== null && outcome.effectId !== attempt.effectId;
  const reported = basisOf(outcome) === 'reported';
  if (attempt.costBasis === 'estimated') {
    const learns = unnamed && !effectClaimed;
    if (reported && (learns || !otherEffect)) {
      return decideReported(attempt, outcome);
    }
    return {
      kind: 'kept',
      learnedEffectId: learns ? outcome.effectId : null,
      // A cost of another effect is not this attempt's.
      recordReport: reported,
      amountConflict: false,
    };
  }
  const contradicts =
    reported &&
    // An identity left out when the attempt settled is no other effect (USG-26).
    ((otherEffect && !(unnamed && effectClaimed)) ||
      decideCorrection(attempt, costOf(outcome)).kind === 'conflict');
  return {
    kind: 'kept',
    learnedEffectId: null,
    recordReport: contradicts,
    amountConflict: contradicts,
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

/** USG-24: not built. */
export function decideEffect(
  _attempt: Pick<SettlingAttempt, 'state'>,
  _effectClaimed: boolean,
): { readonly answer: object; readonly write: boolean } {
  throw new Error('not built');
}
