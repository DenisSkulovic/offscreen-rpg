import type { Outcome } from './settlement.schema.js';
import {
  canonicalDecimal,
  MAX_BIGINT,
  microusdCeil,
  parseDecimal,
} from '../../money/money.rules.js';
import {
  denied,
  type DenyReason,
  type Refusal,
} from '../../transaction/refusal.rules.js';
import type { Decided } from '../operations/operation.rules.js';
import type { AttemptState, CostBasis } from '../../db/tables/column.table.js';

/*
 * What one report about a provider call does to its attempt (USG-22 to USG-28, USG-68, USG-74),
 * decided from what was read. Nothing here reads or writes.
 */

export interface SettlingAttempt {
  readonly state: AttemptState;
  readonly amountMicrousd: bigint;
  readonly effectId: string | null;
  readonly costUsd: string | null;
  readonly costMicrousd: bigint | null;
  readonly costBasis: CostBasis | null;
}

const toCostUsd = (outcome: Outcome): string =>
  canonicalDecimal(parseDecimal(outcome.costUsd));

const toCostBasis = (outcome: Outcome) => outcome.basis ?? 'reported';

/**
 * USG-24: whether an attempt takes the identity its provider named before the cost is known.
 * `effectClaimed`: another attempt of the provider already holds it (USG-26).
 */
export function decideEffect(
  attempt: Pick<SettlingAttempt, 'state'>,
  effectClaimed: boolean,
): Decided<{ readonly status: 'recorded' | 'claimed' } | Refusal> {
  if (attempt.state !== 'authorized') {
    return { answer: denied('not_authorized'), write: false };
  }
  return {
    answer: { status: effectClaimed ? 'claimed' : 'recorded' },
    write: !effectClaimed,
  };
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

/** What an operator should know of a settlement; nothing waits for it (USG-25 to USG-27). */
export type SettlementWarning =
  /** The cost is above the reservation. */
  | 'overrun'
  /** Another attempt of the provider holds the identity the settlement named. */
  | 'effect_claimed'
  /** A reported cost that is not this attempt's, or not its first, changed nothing. */
  | 'report_ignored';

interface Warned {
  readonly warnings: readonly SettlementWarning[];
}

export type SettlementDecision =
  | { readonly kind: 'refused'; readonly reason: DenyReason }
  /** The cost is booked and the rest of the reservation returned. */
  | (Warned & {
      readonly kind: 'booked';
      readonly outcome: Outcome;
      readonly effectId: string | null;
      readonly costUsd: string;
      readonly costMicrousd: bigint;
      readonly costBasis: CostBasis;
      /** USG-68: whether the provider's record is read again. */
      readonly readAgain: boolean;
    })
  /** USG-27, USG-74: the report is the exact cost of an estimated attempt. */
  | (Warned &
      Extract<CorrectionDecision, { kind: 'corrected' }> & {
        readonly outcome: Outcome;
        readonly effectId: string | null;
      })
  /** USG-27: the attempt was settled before; its cost stays. */
  | (Warned & {
      readonly kind: 'kept';
      /** The identity an estimated attempt learns, else null. */
      readonly learnedEffectId: string | null;
    });

/** The reported cost that replaces an estimate, and what the totals move by. */
export type Corrected = Omit<
  Extract<CorrectionDecision, { kind: 'corrected' }>,
  'kind'
> & {
  /** The attempt's effect identity from now on. */
  readonly effectId: string | null;
  /** Without them the attempt keeps its own. */
  readonly measurements?: Outcome['measurements'];
};

/** USG-25: a cost above the reservation is booked in full. */
const listOverrunWarnings = (
  attempt: SettlingAttempt,
  costMicrousd: bigint,
): SettlementWarning[] =>
  costMicrousd > attempt.amountMicrousd ? ['overrun'] : [];

const keepCost = (
  learnedEffectId: string | null,
  warnings: readonly SettlementWarning[] = [],
): SettlementDecision => ({ kind: 'kept', learnedEffectId, warnings });

/** USG-27: a reported result corrects the estimate and names the effect it lacks. */
function decideReported(
  attempt: SettlingAttempt,
  outcome: Outcome,
): SettlementDecision {
  const decided = decideCorrection(attempt, toCostUsd(outcome));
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
    warnings: listOverrunWarnings(attempt, decided.costMicrousd),
  };
}

const namesAnotherEffect = (
  attempt: SettlingAttempt,
  outcome: Outcome,
): boolean =>
  outcome.effectId !== null && outcome.effectId !== attempt.effectId;

/** USG-27: an estimated attempt learns the identity it lacks and takes its own reported cost. */
function decideEstimated(
  attempt: SettlingAttempt,
  outcome: Outcome,
  effectClaimed: boolean,
): SettlementDecision {
  const learns = attempt.effectId === null && !effectClaimed;
  if (toCostBasis(outcome) === 'estimated') {
    return keepCost(learns ? outcome.effectId : null);
  }
  // A cost of another effect is not this attempt's.
  return learns || !namesAnotherEffect(attempt, outcome)
    ? decideReported(attempt, outcome)
    : keepCost(null, ['report_ignored']);
}

/** USG-27: a reported cost stays; another reported result is warned about. */
function decideRepeated(
  attempt: SettlingAttempt,
  outcome: Outcome,
  effectClaimed: boolean,
): SettlementDecision {
  if (toCostBasis(outcome) === 'estimated') {
    return keepCost(null);
  }
  // An identity left out when the attempt settled is no other effect (USG-26).
  const leftOut = attempt.effectId === null && effectClaimed;
  const same =
    (leftOut || !namesAnotherEffect(attempt, outcome)) &&
    decideCorrection(attempt, toCostUsd(outcome)).kind !== 'conflict';
  return keepCost(null, same ? [] : ['report_ignored']);
}

function decideBooked(
  attempt: SettlingAttempt,
  named: Outcome,
  effectClaimed: boolean,
): SettlementDecision {
  const outcome = effectClaimed ? { ...named, effectId: null } : named;
  const costUsd = toCostUsd(outcome);
  const costMicrousd = microusdCeil(parseDecimal(costUsd));
  if (costMicrousd > MAX_BIGINT) {
    return { kind: 'refused', reason: 'invalid_input' };
  }
  // A settlement that names no identity keeps the one already recorded, unless it was
  // contradicted (USG-22).
  const effectId = outcome.contradictoryEffect
    ? null
    : (outcome.effectId ?? attempt.effectId);
  const costBasis = toCostBasis(outcome);
  return {
    kind: 'booked',
    outcome,
    effectId,
    costUsd,
    costMicrousd,
    costBasis,
    readAgain: costBasis === 'estimated' && effectId !== null,
    warnings: [
      ...(effectClaimed ? (['effect_claimed'] as const) : []),
      ...listOverrunWarnings(attempt, costMicrousd),
    ],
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
  switch (attempt.state) {
    case 'authorized':
      return decideBooked(attempt, outcome, effectClaimed);
    case 'settled':
      return attempt.costBasis === 'estimated'
        ? decideEstimated(attempt, outcome, effectClaimed)
        : decideRepeated(attempt, outcome, effectClaimed);
    case 'reserved':
    case 'released':
      return { kind: 'refused', reason: 'not_authorized' };
  }
}
