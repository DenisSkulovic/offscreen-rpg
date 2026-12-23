import { denied } from '../finance/refusal.types.js';
import { effectInput, settleInput } from '../settlement/settlement.schema.js';
import {
  decideEffect,
  decideSettlement,
  type SettlementDecision,
} from '../settlement/settlement.rules.js';
import { correctHeld, type HeldAttempt } from './fake-ledger.mapper.js';
import type { FakeLedgerState, Rules } from './fake-ledger.state.js';

/** The outcomes of provider calls over the ledger in memory. */
export class FakeSettlementService implements Rules<
  'recordEffect' | 'settleAttempt'
> {
  constructor(private readonly ledger: FakeLedgerState) {}

  recordEffect: Rules['recordEffect'] = (input) => {
    const parsed = effectInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { attemptId, effectId } = parsed.data;
    const found = this.findReported(attemptId, effectId);
    if (found === undefined) {
      return denied('attempt_missing');
    }
    const { answer, write } = decideEffect(found.attempt, found.effectClaimed);
    if (write) {
      found.attempt.effectId = effectId;
    }
    return answer;
  };

  settleAttempt: Rules['settleAttempt'] = (input) => {
    const parsed = settleInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { attemptId, outcome } = parsed.data;
    const found = this.findReported(attemptId, outcome.effectId);
    if (found === undefined) {
      return denied('attempt_missing');
    }
    const decided = decideSettlement(
      found.attempt,
      outcome,
      found.effectClaimed,
    );
    if (decided.kind === 'refused') {
      return denied(decided.reason);
    }
    this.keep(found.attempt, decided);
    return { status: 'settled', warnings: decided.warnings };
  };

  /**
   * The attempt, and whether another one of its provider already has the identity named for its
   * effect (USG-26).
   */
  private findReported(
    attemptId: string,
    effectId: string | null,
  ): { attempt: HeldAttempt; effectClaimed: boolean } | undefined {
    const attempts = this.ledger.current.operations.flatMap(
      (op) => op.attempts,
    );
    const attempt = attempts.find((a) => a.attemptId === attemptId);
    return (
      attempt && {
        attempt,
        effectClaimed:
          effectId !== null &&
          attempts.some(
            (other) =>
              other !== attempt &&
              other.provider === attempt.provider &&
              other.effectId === effectId,
          ),
      }
    );
  }

  /** Keeps in memory what `decideSettlement` says a cost does to an attempt. */
  private keep(
    attempt: HeldAttempt,
    decided: Exclude<SettlementDecision, { kind: 'refused' }>,
  ): void {
    const now = this.ledger.now().toISOString();
    if (decided.kind === 'corrected') {
      attempt.effectId = decided.effectId;
      correctHeld(attempt, decided, decided.outcome.measurements);
    } else if (decided.kind === 'booked') {
      const { effectId, costUsd, costMicrousd, costBasis } = decided;
      Object.assign(attempt, {
        state: 'settled',
        settledBy: 'runtime',
        measurements: decided.outcome.measurements ?? null,
        ...{ effectId, costUsd, costMicrousd, costBasis, endedAt: now },
        reconcileAfter: decided.readAgain ? now : null,
      } satisfies Partial<HeldAttempt>);
    } else if (decided.learnedEffectId !== null) {
      attempt.effectId = decided.learnedEffectId;
      attempt.reconcileAfter = now;
    }
  }
}
