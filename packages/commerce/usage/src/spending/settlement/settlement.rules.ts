import type { AttemptState, CostBasis } from '../../db/tables/column.table.js';
import {
  canonicalDecimal,
  MAX_BIGINT,
  microusdCeil,
  parseDecimal,
} from '../../money/money.rules.js';
import { refused } from '../../transaction/refusal.rules.js';
import type { Refusal } from '../../transaction/refusal.rules.js';
import type { Decided } from '../operations/operation.rules.js';
import type { Outcome } from './settlement.schema.js';

export interface SettlingAttempt {
  readonly state: AttemptState;
  readonly amountMicrousd: bigint;
  readonly effectId: string | null;
  readonly costUsd: string | null;
  readonly costMicrousd: bigint | null;
  readonly costBasis: CostBasis | null;
}

export type EstimatedAttempt = Pick<
  SettlingAttempt,
  'state' | 'costUsd' | 'costMicrousd' | 'costBasis'
>;

export type CorrectionDecision =
  | Refusal
  /** The cost was reported before and stays: the same one, or another. */
  | { readonly kind: 'existing' | 'conflict' }
  | ReplacedCost;

/** What an operator should know of a settlement; nothing waits for it (USG-149). */
export type SettlementWarning =
  /** The cost is above the reservation (USG-25). */
  | 'overrun'
  /** Another attempt of the provider holds the identity the settlement named (USG-161). */
  | 'effect_claimed'
  /** A reported cost that is not this attempt's, or not its first, changed nothing (USG-167). */
  | 'report_ignored';

/** The cost is booked and the rest of the reservation returned (USG-154, USG-155). */
export interface BookedCost extends Warned {
  readonly kind: 'booked';
  readonly outcome: Outcome;
  readonly effectId: string | null;
  readonly costUsd: string;
  readonly costMicrousd: bigint;
  readonly costBasis: CostBasis;
  /** Whether the provider's record is read again (USG-68). */
  readonly readAgain: boolean;
}

export type SettlementDecision =
  | Refusal
  | BookedCost
  /** The report is the exact cost of an estimated attempt (USG-165). */
  | (Warned &
      ReplacedCost & {
        readonly outcome: Outcome;
        readonly effectId: string | null;
      })
  /** The attempt was settled before; its cost stays (USG-27, USG-163). */
  | (Warned & {
      readonly kind: 'kept';
      /** The identity an estimated attempt learns (USG-164), else null. */
      readonly learnedEffectId: string | null;
    });

/** The reported cost that replaces an estimate, and what the totals move by. */
export type Corrected = Omit<ReplacedCost, 'kind'> & {
  /** The attempt's effect identity from now on. */
  readonly effectId: string | null;
  /** Without them the attempt keeps its own (USG-182). */
  readonly measurements?: Outcome['measurements'];
};

interface ReplacedCost {
  readonly kind: 'corrected';
  readonly costUsd: string;
  readonly costMicrousd: bigint;
  /** What the totals move by; negative when the estimate was too high. */
  readonly deltaMicrousd: bigint;
}

interface Warned {
  readonly warnings: readonly SettlementWarning[];
}

/** One billion US dollars: far above any call, far below what a total holds (USG-279). */
const MAX_CORRECTION_MICROUSD = 1_000_000_000_000_000n;

/**
 * Whether an attempt takes the identity its provider named before the cost is known (USG-24).
 * `effectClaimed`: another attempt of the provider already holds it (USG-158).
 */
export function decideEffect(
  attempt: Pick<SettlingAttempt, 'state'>,
  effectClaimed: boolean,
): Decided<{ readonly kind: 'recorded' | 'claimed' } | Refusal> {
  if (attempt.state !== 'authorized') {
    return { answer: refused('not_authorized'), write: false };
  }
  return {
    answer: { kind: effectClaimed ? 'claimed' : 'recorded' },
    write: !effectClaimed,
  };
}

/** What the cost the provider reported does to the attempt (USG-74, USG-183 to USG-185, USG-279). */
export function decideCorrection(
  attempt: EstimatedAttempt,
  reportedUsd: string,
): CorrectionDecision {
  if (
    attempt.state !== 'settled' ||
    attempt.costUsd === null ||
    attempt.costMicrousd === null
  ) {
    return refused('not_settled');
  }
  const reported = parseDecimal(reportedUsd);
  const costUsd = canonicalDecimal(reported);
  if (attempt.costBasis === 'reported') {
    const same = costUsd === canonicalDecimal(parseDecimal(attempt.costUsd));
    return { kind: same ? 'existing' : 'conflict' };
  }
  const costMicrousd = microusdCeil(reported);
  return costMicrousd > MAX_CORRECTION_MICROUSD
    ? refused('invalid_input')
    : {
        kind: 'corrected',
        costUsd,
        costMicrousd,
        deltaMicrousd: costMicrousd - attempt.costMicrousd,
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
      return refused('not_authorized');
  }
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
    return refused('invalid_input');
  }
  // A settlement that names no identity keeps the one already recorded (USG-151), unless the
  // provider contradicted itself (USG-152).
  const effectId =
    outcome.contradictoryEffect === true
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

function toCostUsd(outcome: Outcome): string {
  return canonicalDecimal(parseDecimal(outcome.costUsd));
}

function toCostBasis(outcome: Outcome): CostBasis {
  return outcome.basis ?? 'reported';
}

/** A cost above the reservation is booked in full (USG-25). */
function listOverrunWarnings(
  attempt: SettlingAttempt,
  costMicrousd: bigint,
): readonly SettlementWarning[] {
  return costMicrousd > attempt.amountMicrousd ? ['overrun'] : [];
}

/** An estimated attempt learns the identity it lacks (USG-164) and takes its own reported cost (USG-165). */
function decideEstimated(
  attempt: SettlingAttempt,
  outcome: Outcome,
  effectClaimed: boolean,
): SettlementDecision {
  const learns = attempt.effectId === null && !effectClaimed;
  if (toCostBasis(outcome) === 'estimated') {
    return keepCost(learns ? outcome.effectId : null);
  }
  // A cost of another effect is not this attempt's (USG-167).
  return learns || !namesAnotherEffect(attempt, outcome)
    ? decideReported(attempt, outcome)
    : keepCost(null, ['report_ignored']);
}

function keepCost(
  learnedEffectId: string | null,
  warnings: readonly SettlementWarning[] = [],
): SettlementDecision {
  return { kind: 'kept', learnedEffectId, warnings };
}

function namesAnotherEffect(
  attempt: SettlingAttempt,
  outcome: Outcome,
): boolean {
  return outcome.effectId !== null && outcome.effectId !== attempt.effectId;
}

/** A reported result corrects the estimate and names the effect it lacks (USG-165, USG-166). */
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

/** A reported cost stays (USG-27); another reported result is warned about (USG-167). */
function decideRepeated(
  attempt: SettlingAttempt,
  outcome: Outcome,
  effectClaimed: boolean,
): SettlementDecision {
  if (toCostBasis(outcome) === 'estimated') {
    return keepCost(null);
  }
  // An identity left out when the attempt settled is no other effect (USG-162).
  const leftOut = attempt.effectId === null && effectClaimed;
  const same =
    (leftOut || !namesAnotherEffect(attempt, outcome)) &&
    decideCorrection(attempt, toCostUsd(outcome)).kind !== 'conflict';
  return keepCost(null, same ? [] : ['report_ignored']);
}
