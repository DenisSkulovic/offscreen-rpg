import { decideSettlement } from '../decisions/settlement.js';
import type { Outcome } from '../inputs.js';
import type { Settled } from '../settlement.js';
import type { Flag } from '../settlement-record.js';
import { denied, type Refusal } from '../transaction.js';
import type { HeldAttempt } from './fake-ledger.js';

const raise = (attempt: HeldAttempt, flag: Flag): void => {
  if (!attempt.flags.includes(flag)) {
    attempt.flags.push(flag);
  }
};

/**
 * Keeps in memory what `decideSettlement` says a report does to an attempt. `effectClaimed`:
 * another attempt of the provider already has the identity the outcome names (USG-26).
 */
export function settleHeld(
  attempt: HeldAttempt,
  outcome: Outcome,
  effectClaimed: boolean,
): Settled | Refusal {
  const decided = decideSettlement(attempt, outcome, effectClaimed);
  if (decided.kind === 'refused') {
    return denied(decided.reason);
  }
  attempt.reported = true;
  if (decided.kind === 'kept') {
    attempt.effectId ??= decided.learnedEffectId;
    if (decided.amountConflict) {
      raise(attempt, 'amount_conflict');
    }
  } else if (decided.kind === 'held') {
    attempt.effectId = decided.effectId ?? attempt.effectId;
    raise(attempt, 'unknown_outcome');
  } else {
    const { effectId, costUsd, costMicrousd, costBasis } = decided;
    attempt.flags = attempt.flags.filter((flag) => flag !== 'unknown_outcome');
    Object.assign(attempt, {
      state: 'settled',
      settledBy: 'runtime',
      measurements: decided.outcome.measurements ?? null,
      ...{ effectId, costUsd, costMicrousd, costBasis },
    } satisfies Partial<HeldAttempt>);
    if (decided.overrun) {
      raise(attempt, 'overrun');
    }
  }
  return {
    status: decided.kind === 'held' ? 'held' : 'settled',
    flags: [...attempt.flags],
  };
}
