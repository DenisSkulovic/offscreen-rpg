import type { z } from 'zod';
import { refused } from '../transaction/refusal.rules.js';
import type { Refusal } from '../transaction/refusal.rules.js';
import type { DueReconciliation } from '../spending/settlement/settlement.repository.js';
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
} from '../spending/settlement/settlement.rules.js';
import type { SettlementDecision } from '../spending/settlement/settlement.rules.js';
import type { FinanceLock } from '../transaction/finance-lock.state.js';
import type { HeldAttempt } from './fake-ledger.mapper.js';
import type { FakeLedgerState, Rules } from './fake-ledger.state.js';
import type { UsageAnswers, UsageInputs } from './told-answers.state.js';

interface ReportedAttempt {
  readonly attempt: HeldAttempt;
  readonly effectClaimed: boolean;
}

/** What provider calls cost, and the reconciling of estimates, over the ledger in memory. */
export class FakeSettlementService implements Rules<
  'recordEffect' | 'claimReconciliations' | 'postponeReconciliation'
> {
  constructor(private readonly ledger: FakeLedgerState) {}

  recordEffect: Rules['recordEffect'] = (input) => {
    const parsed = effectInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { attemptId, effectId } = parsed.data;
    const found = this.findReported(attemptId, effectId);
    if (found === undefined) {
      return refused('attempt_missing');
    }
    const { answer, write } = decideEffect(found.attempt, found.effectClaimed);
    if (write) {
      found.attempt.effectId = effectId;
    }
    return answer;
  };

  settleAttempt = (
    input: UsageInputs['settleAttempt'],
    fin: FinanceLock,
  ): UsageAnswers['settleAttempt'] => {
    const parsed = settleInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { attemptId, outcome } = parsed.data;
    const found = this.findReported(attemptId, outcome.effectId);
    if (found === undefined) {
      return refused('attempt_missing');
    }
    const decided = decideSettlement(
      found.attempt,
      outcome,
      found.effectClaimed,
    );
    if (decided.kind === 'refused') {
      return decided;
    }
    const before = found.attempt.costMicrousd ?? 0n;
    this.keep(found.attempt, decided);
    this.noteMovement(fin, found.attempt, before);
    return { kind: 'settled', warnings: decided.warnings };
  };

  claimReconciliations: Rules['claimReconciliations'] = (input) => {
    const parsed = claimInput.safeParse(input);
    return parsed.success ? this.claim(parsed.data) : refused('invalid_input');
  };

  correctAttempt = (
    input: UsageInputs['correctAttempt'],
    fin: FinanceLock,
  ): UsageAnswers['correctAttempt'] => {
    const parsed = correctInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { attemptId, costUsd, measurements } = parsed.data;
    const attempt = this.findAttempt(attemptId);
    if (attempt === undefined) {
      return refused('attempt_missing');
    }
    const decided = decideCorrection(attempt, costUsd);
    if (decided.kind !== 'corrected') {
      return decided;
    }
    const before = attempt.costMicrousd ?? 0n;
    this.correctHeld(attempt, decided, measurements);
    this.noteMovement(fin, attempt, before);
    const { costMicrousd, deltaMicrousd } = decided;
    return { kind: 'corrected', costMicrousd, deltaMicrousd };
  };

  postponeReconciliation: Rules['postponeReconciliation'] = (input) => {
    const parsed = postponeInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { attemptId, otherIdentity } = parsed.data;
    const attempt = this.findAttempt(attemptId);
    if (attempt === undefined) {
      return refused('attempt_missing');
    }
    const { answer, write } = decidePostponement(attempt, {
      now: this.ledger.now().getTime(),
      otherIdentity: otherIdentity === true,
    });
    if (write) {
      attempt.reconcileAfter =
        answer.kind === 'postponed' ? answer.readAfter : null;
    }
    return answer;
  };

  /**
   * The attempt, and whether another one of its provider already has the identity named for its
   * effect (USG-26).
   */
  private findReported(
    attemptId: string,
    effectId: string | null,
  ): ReportedAttempt | undefined {
    const attempt = this.findAttempt(attemptId);
    if (attempt === undefined) {
      return undefined;
    }
    const effectClaimed =
      effectId !== null &&
      this.listAttempts().some(
        (other) =>
          other !== attempt &&
          other.provider === attempt.provider &&
          other.effectId === effectId,
      );
    return { attempt, effectClaimed };
  }

  private findAttempt(attemptId: string): HeldAttempt | undefined {
    return this.listAttempts().find((held) => held.attemptId === attemptId);
  }

  private listAttempts(): readonly HeldAttempt[] {
    return this.ledger.current.operations.flatMap((op) => op.attempts);
  }

  /** Keeps in memory what `decideSettlement` says a cost does to an attempt. */
  private keep(
    attempt: HeldAttempt,
    decided: Exclude<SettlementDecision, Refusal>,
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

  /** Tells the transaction what the attempt's cost moved by, as the real one does (USG-307). */
  private noteMovement(
    fin: FinanceLock,
    attempt: HeldAttempt,
    before: bigint,
  ): void {
    const op = this.ledger.current.operations.find(({ attempts }) =>
      attempts.includes(attempt),
    );
    if (op === undefined) {
      throw new Error('an attempt without its operation');
    }
    const { operationId: id, mode, accountId, openedAt } = op;
    const { source, provider, item, costMicrousd } = attempt;
    fin.noteMovement({
      op: { id, mode, accountId, openedDay: openedAt.slice(0, 10) },
      route: { source, provider, item },
      settled: (costMicrousd ?? 0n) - before,
    });
  }

  /** The due reads, the longest due first, each moved ahead by the claim's length (USG-73). */
  private claim({
    provider,
    limit,
    claimSeconds,
  }: z.output<typeof claimInput>): ReturnType<Rules['claimReconciliations']> {
    const now = this.ledger.now().getTime();
    const due = this.listAttempts()
      .filter(
        (attempt) =>
          attempt.provider === provider && this.readDueTime(attempt) <= now,
      )
      .sort((a, b) => this.compareDue(a, b))
      .slice(0, limit);
    const readAfter = new Date(now + claimSeconds * 1000).toISOString();
    return {
      kind: 'claimed',
      attempts: due.map((attempt) => this.claimRead(attempt, readAfter)),
    };
  }

  private compareDue(a: HeldAttempt, b: HeldAttempt): number {
    const earlier = this.readDueTime(a) - this.readDueTime(b);
    if (earlier !== 0) {
      return earlier;
    }
    return a.attemptId < b.attemptId ? -1 : 1;
  }

  private readDueTime(attempt: HeldAttempt): number {
    return attempt.reconcileAfter === null
      ? Infinity
      : Date.parse(attempt.reconcileAfter);
  }

  private claimRead(
    attempt: HeldAttempt,
    readAfter: string,
  ): DueReconciliation {
    const { attemptId, effectId, endedAt, amountMicrousd } = attempt;
    if (effectId === null || endedAt === null) {
      throw new Error(
        'a read is due only of an ended attempt with its identity',
      );
    }
    const { source, provider, item, host } = attempt;
    attempt.reconcileAfter = readAfter;
    return {
      ...{ attemptId, effectId, source, provider, item, host },
      ...{ amountMicrousd, endedAt },
    };
  }
}
