import type { z } from 'zod';
import { conflict, denied } from '../transaction/refusal.rules.js';
import { decidePostponement } from '../spending/settlement/reconciliation.rules.js';
import {
  claimInput,
  correctInput,
  effectInput,
  postponeInput,
  settleInput,
} from '../spending/settlement/settlement.schema.js';
import {
  decideCorrection,
  decideEffect,
  decideSettlement,
  type SettlementDecision,
} from '../spending/settlement/settlement.rules.js';
import type { HeldAttempt } from './fake-ledger.mapper.js';
import type { FakeLedgerState, Rules } from './fake-ledger.state.js';

/** What provider calls cost, and the reconciling of estimates, over the ledger in memory. */
export class FakeSettlementService implements Rules<
  | 'recordEffect'
  | 'settleAttempt'
  | 'claimReconciliations'
  | 'correctAttempt'
  | 'postponeReconciliation'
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

  claimReconciliations: Rules['claimReconciliations'] = (input) => {
    const parsed = claimInput.safeParse(input);
    return parsed.success ? this.claim(parsed.data) : denied('invalid_input');
  };

  correctAttempt: Rules['correctAttempt'] = (input) => {
    const parsed = correctInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { attemptId, costUsd, measurements } = parsed.data;
    const attempt = this.findAttempt(attemptId);
    if (attempt === undefined) {
      return denied('attempt_missing');
    }
    const decided = decideCorrection(attempt, costUsd);
    if (decided.kind === 'refused') {
      return denied(decided.reason);
    }
    if (decided.kind !== 'corrected') {
      return decided.kind === 'conflict' ? conflict : { status: 'existing' };
    }
    this.correctHeld(attempt, decided, measurements);
    const { costMicrousd, deltaMicrousd } = decided;
    return { status: 'corrected', costMicrousd, deltaMicrousd };
  };

  postponeReconciliation: Rules['postponeReconciliation'] = (input) => {
    const parsed = postponeInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { attemptId, otherIdentity } = parsed.data;
    const attempt = this.findAttempt(attemptId);
    if (attempt === undefined) {
      return denied('attempt_missing');
    }
    const { answer, write } = decidePostponement(attempt, {
      now: this.ledger.now().getTime(),
      otherIdentity: otherIdentity === true,
    });
    if (write) {
      attempt.reconcileAfter =
        answer.status === 'postponed' ? answer.readAfter : null;
    }
    return answer;
  };

  private attempts(): HeldAttempt[] {
    return this.ledger.current.operations.flatMap((op) => op.attempts);
  }

  private findAttempt(attemptId: string): HeldAttempt | undefined {
    return this.attempts().find((a) => a.attemptId === attemptId);
  }

  /**
   * The attempt, and whether another one of its provider already has the identity named for its
   * effect (USG-26).
   */
  private findReported(
    attemptId: string,
    effectId: string | null,
  ): { attempt: HeldAttempt; effectClaimed: boolean } | undefined {
    const attempt = this.findAttempt(attemptId);
    return (
      attempt && {
        attempt,
        effectClaimed:
          effectId !== null &&
          this.attempts().some(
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
      this.correctHeld(attempt, decided, decided.outcome.measurements);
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

  private readDueTime(attempt: HeldAttempt): number {
    return attempt.reconcileAfter === null
      ? Infinity
      : Date.parse(attempt.reconcileAfter);
  }

  private claim({
    provider,
    limit,
    claimSeconds,
  }: z.output<typeof claimInput>) {
    const now = this.ledger.now().getTime();
    const due = this.attempts()
      .filter((a) => a.provider === provider && this.readDueTime(a) <= now)
      .sort(
        (a, b) =>
          this.readDueTime(a) - this.readDueTime(b) ||
          (a.attemptId < b.attemptId ? -1 : 1),
      )
      .slice(0, limit);
    const attempts = due.map((attempt) => {
      const { attemptId, effectId, endedAt, amountMicrousd } = attempt;
      if (effectId === null || endedAt === null) {
        throw new Error(
          'a read is due only of an ended attempt with its identity',
        );
      }
      const { source, provider, item, host } = attempt;
      attempt.reconcileAfter = new Date(
        now + claimSeconds * 1000,
      ).toISOString();
      return {
        ...{ attemptId, effectId, source, provider, item, host },
        ...{ amountMicrousd, endedAt },
      };
    });
    return { status: 'claimed', attempts } as const;
  }

  /** Keeps in memory the reported cost that replaces the attempt's estimate (USG-74). */
  private correctHeld(
    attempt: HeldAttempt,
    { costUsd, costMicrousd }: Pick<HeldAttempt, 'costUsd' | 'costMicrousd'>,
    measurements: HeldAttempt['measurements'] | undefined,
  ): void {
    Object.assign(attempt, {
      ...{ costUsd, costMicrousd },
      costBasis: 'reported',
      reconcileAfter: null,
      measurements: measurements ?? attempt.measurements,
    } satisfies Partial<HeldAttempt>);
  }
}
