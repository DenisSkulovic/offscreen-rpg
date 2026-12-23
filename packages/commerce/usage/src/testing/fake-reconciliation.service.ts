import type { z } from 'zod';
import { conflict, denied } from '../finance/refusal.rules.js';
import {
  claimInput,
  correctInput,
  postponeInput,
} from '../reconciling/reconciliation.schema.js';
import { decidePostponement } from '../reconciling/reconciliation.rules.js';
import { decideCorrection } from '../settling/settlement.rules.js';
import { correctHeld, type HeldAttempt } from './fake-ledger.mapper.js';
import type { FakeLedgerState, Rules } from './fake-ledger.state.js';

const dueAt = (attempt: HeldAttempt): number =>
  attempt.reconcileAfter === null
    ? Infinity
    : Date.parse(attempt.reconcileAfter);

/** Reconciling estimates over the ledger in memory, by the decisions the real operations make. */
export class FakeReconciliationService implements Rules<
  'claimReconciliations' | 'correctAttempt' | 'postponeReconciliation'
> {
  constructor(private readonly ledger: FakeLedgerState) {}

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
    correctHeld(attempt, decided, measurements);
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

  private claim({
    provider,
    limit,
    claimSeconds,
  }: z.output<typeof claimInput>) {
    const now = this.ledger.now().getTime();
    const due = this.attempts()
      .filter((a) => a.provider === provider && dueAt(a) <= now)
      .sort(
        (a, b) => dueAt(a) - dueAt(b) || (a.attemptId < b.attemptId ? -1 : 1),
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
}
