import type { Outcome } from '../inputs.js';
import {
  canonicalDecimal,
  MAX_BIGINT,
  microusdCeil,
  parseDecimal,
} from '../money.js';
import type { Settled } from '../settlement.js';
import { costOf, type Flag, type KnownOutcome } from '../settlement-record.js';
import { denied, type Refusal } from '../transaction.js';
import type { HeldAttempt } from './fake-ledger.js';

/* What a reported outcome does to an attempt the fake holds (USG-22 to USG-28). */

const answer = (attempt: HeldAttempt, status: Settled['status']): Settled => ({
  status,
  flags: [...attempt.flags],
});

const raise = (attempt: HeldAttempt, flag: Flag): void => {
  if (!attempt.flags.includes(flag)) {
    attempt.flags.push(flag);
  }
};

const basisOf = (outcome: KnownOutcome) => outcome.basis ?? 'reported';

/** USG-27: a settled attempt keeps its cost; an estimated one may still learn its identity. */
function reportOnSettled(
  attempt: HeldAttempt,
  outcome: Outcome,
  claimed: boolean,
): Settled {
  if (outcome.kind === 'unknown') {
    return answer(attempt, 'settled');
  }
  if (attempt.basis === 'estimated') {
    attempt.effectId ??= claimed ? null : outcome.effectId;
    return answer(attempt, 'settled');
  }
  const same =
    outcome.effectId === attempt.effectId &&
    costOf(outcome) === canonicalDecimal(parseDecimal(attempt.costUsd ?? '0'));
  if (basisOf(outcome) === 'reported' && !same) {
    raise(attempt, 'amount_conflict');
  }
  return answer(attempt, 'settled');
}

/** USG-22, USG-23, USG-25: the exact cost is booked and the open question is resolved. */
function book(attempt: HeldAttempt, outcome: KnownOutcome): Settled | Refusal {
  const costUsd = costOf(outcome);
  const costMicrousd = microusdCeil(parseDecimal(costUsd));
  if (costMicrousd > MAX_BIGINT) {
    return denied('invalid_input');
  }
  Object.assign(attempt, {
    state: 'settled',
    costUsd,
    costMicrousd,
    basis: basisOf(outcome),
    measurements: outcome.measurements ?? null,
    settledBy: 'runtime',
    effectId:
      'contradictoryEffect' in outcome
        ? null
        : (outcome.effectId ?? attempt.effectId),
    flags: attempt.flags.filter((flag) => flag !== 'unknown_outcome'),
  });
  if (costMicrousd > attempt.amountMicrousd) {
    raise(attempt, 'overrun');
  }
  return answer(attempt, 'settled');
}

/** `claimed`: another attempt of the provider already has the identity the outcome names (USG-26). */
export function settleHeld(
  attempt: HeldAttempt,
  outcome: Outcome,
  claimed: boolean,
): Settled | Refusal {
  if (attempt.state !== 'authorized' && attempt.state !== 'settled') {
    return denied('not_authorized');
  }
  if (outcome.kind === 'not_charged' && outcome.effectId === null) {
    return denied('evidence_required');
  }
  if (attempt.state === 'settled') {
    return reportOnSettled(attempt, outcome, claimed);
  }
  attempt.reported = true;
  const own = claimed ? { ...outcome, effectId: null } : outcome;
  if (own.kind !== 'unknown') {
    return book(attempt, own);
  }
  attempt.effectId = own.effectId ?? attempt.effectId;
  raise(attempt, 'unknown_outcome');
  return answer(attempt, 'held');
}
