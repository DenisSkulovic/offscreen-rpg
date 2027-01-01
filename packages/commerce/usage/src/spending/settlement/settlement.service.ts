import type { Tx } from '@offscreen/db';
import type {
  AttemptRepository,
  AttemptRow,
} from '../attempts/attempt.repository.js';
import type { DatabaseClockRepository } from '../../db/database-clock.repository.js';
import type { FinanceLock } from '../../transaction/finance-lock.state.js';
import { refused } from '../../transaction/refusal.rules.js';
import type { Conflict, Refusal } from '../../transaction/refusal.rules.js';
import type { AllocationRepository } from '../operations/allocation.repository.js';
import type { OperationRepository } from '../operations/operation.repository.js';
import { decidePostponement } from './reconciliation.rules.js';
import type { Postponed } from './reconciliation.rules.js';
import type {
  DueReconciliation,
  SettlementRepository,
} from './settlement.repository.js';
import {
  decideCorrection,
  decideEffect,
  decideSettlement,
} from './settlement.rules.js';
import type {
  BookedCost,
  Corrected,
  SettlementDecision,
  SettlementWarning,
} from './settlement.rules.js';
import {
  claimInput,
  correctInput,
  effectInput,
  postponeInput,
  settleInput,
} from './settlement.schema.js';
import type {
  ClaimInput,
  CorrectInput,
  EffectInput,
  PostponeInput,
  Outcome,
  SettleInput,
} from './settlement.schema.js';

export interface Settled {
  readonly kind: 'settled';
  readonly warnings: readonly SettlementWarning[];
}

type Claimed =
  | {
      readonly kind: 'claimed';
      readonly attempts: readonly DueReconciliation[];
    }
  | Refusal;

type CorrectionAnswer =
  | {
      readonly kind: 'corrected';
      readonly costMicrousd: bigint;
      readonly deltaMicrousd: bigint;
    }
  | { readonly kind: 'existing' }
  | Conflict
  | Refusal;

interface Correction {
  readonly corrected: Corrected;
  /** What the settlement record says was named with the cost (USG-179). */
  readonly named: Pick<Outcome, 'effectId' | 'priceList'>;
}

/**
 * What a provider call cost: the provider's identity for its effect (USG-24), then its cost,
 * reported or estimated (USG-22), and reconciling an estimate with the provider's record: which
 * records are due (USG-73), the one correction (USG-74) and when a record is read again (USG-75).
 * The caller reads the records.
 */
export class SettlementService {
  constructor(
    private readonly settlements: SettlementRepository,
    private readonly attempts: AttemptRepository,
    private readonly operations: OperationRepository,
    private readonly allocations: AllocationRepository,
    private readonly clock: DatabaseClockRepository,
  ) {}

  /** Notes the provider's identity for a call's effect, before its cost is known (USG-24). */
  async recordEffect(
    tx: Tx,
    fin: FinanceLock,
    input: EffectInput,
  ): Promise<{ readonly kind: 'recorded' | 'claimed' } | Refusal> {
    fin.assertHolds(tx);
    const parsed = effectInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { attemptId, effectId } = parsed.data;
    const attempt = await this.attempts.lockAttempt(tx, attemptId);
    if (attempt === undefined) {
      return refused('attempt_missing');
    }
    const decided = decideEffect(
      attempt,
      await this.settlements.isEffectClaimed(tx, attempt, effectId),
    );
    if (decided.write) {
      await this.settlements.recordEffectId(tx, {
        attemptId: attempt.id,
        effectId,
      });
    }
    return decided.answer;
  }

  /** Records what a provider call cost (USG-22), also when it was settled before (USG-27, USG-165). */
  async settleAttempt(
    tx: Tx,
    fin: FinanceLock,
    input: SettleInput,
  ): Promise<Settled | Refusal> {
    fin.assertHolds(tx);
    const parsed = settleInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { attemptId, outcome } = parsed.data;
    const attempt = await this.attempts.lockAttempt(tx, attemptId);
    if (attempt === undefined) {
      return refused('attempt_missing');
    }
    const effectClaimed =
      outcome.effectId !== null &&
      (await this.settlements.isEffectClaimed(tx, attempt, outcome.effectId));
    const decided = decideSettlement(attempt, outcome, effectClaimed);
    if (decided.kind === 'refused') {
      return decided;
    }
    await this.writeDecision(tx, fin, attempt, decided);
    return { kind: 'settled', warnings: decided.warnings };
  }

  /**
   * Takes the due reads, the longest due first (USG-73). Two claims take different ones: the second
   * skips what the first holds (USG-314) and finds its reads moved ahead afterwards (USG-173).
   */
  async claimReconciliations(
    tx: Tx,
    fin: FinanceLock,
    input: ClaimInput,
  ): Promise<Claimed> {
    fin.assertHolds(tx);
    const parsed = claimInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { provider, limit, claimSeconds } = parsed.data;
    const attempts = await this.settlements.listDue(tx, provider, limit);
    if (attempts.length > 0) {
      await this.settlements.postponeClaimed(
        tx,
        attempts.map(({ attemptId }) => attemptId),
        claimSeconds,
      );
    }
    return { kind: 'claimed', attempts };
  }

  /** Replaces an estimated cost with the one the provider reported (USG-74). */
  async correctAttempt(
    tx: Tx,
    fin: FinanceLock,
    input: CorrectInput,
  ): Promise<CorrectionAnswer> {
    fin.assertHolds(tx);
    const parsed = correctInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { attemptId, measurements } = parsed.data;
    const attempt = await this.attempts.lockAttempt(tx, attemptId);
    if (attempt === undefined) {
      return refused('attempt_missing');
    }
    const decided = decideCorrection(attempt, parsed.data.costUsd);
    if (decided.kind !== 'corrected') {
      return decided;
    }
    const { costMicrousd, deltaMicrousd } = decided;
    const { effectId } = attempt;
    await this.writeCorrection(tx, fin, attempt, {
      corrected: { ...decided, effectId, measurements },
      named: { effectId },
    });
    return { kind: 'corrected', costMicrousd, deltaMicrousd };
  }

  /** Says when the record is read again, after a read that gave no cost for this attempt (USG-75). */
  async postponeReconciliation(
    tx: Tx,
    fin: FinanceLock,
    input: PostponeInput,
  ): Promise<Postponed | Refusal> {
    fin.assertHolds(tx);
    const parsed = postponeInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const attempt = await this.attempts.lockAttempt(tx, parsed.data.attemptId);
    if (attempt === undefined) {
      return refused('attempt_missing');
    }
    const { answer, write } = decidePostponement(attempt, {
      now: Date.parse(await this.clock.readTime(tx)),
      otherIdentity: parsed.data.otherIdentity === true,
    });
    if (write) {
      await this.settlements.setNextRead(tx, {
        attemptId: attempt.id,
        readAfter: answer.kind === 'postponed' ? answer.readAfter : null,
      });
    }
    return answer;
  }

  private async writeDecision(
    tx: Tx,
    fin: FinanceLock,
    attempt: AttemptRow,
    decided: Exclude<SettlementDecision, Refusal>,
  ): Promise<void> {
    if (decided.kind === 'booked') {
      await this.writeBooked(tx, fin, attempt, decided);
    } else if (decided.kind === 'corrected') {
      const { measurements, effectId, priceList } = decided.outcome;
      await this.writeCorrection(tx, fin, attempt, {
        corrected: { ...decided, measurements },
        named: { effectId, priceList },
      });
    } else if (decided.learnedEffectId !== null) {
      await this.settlements.learnEffectId(tx, {
        attemptId: attempt.id,
        effectId: decided.learnedEffectId,
      });
    }
  }

  /** Books the cost and returns the rest of the reservation (USG-154, USG-155). */
  private async writeBooked(
    tx: Tx,
    fin: FinanceLock,
    attempt: AttemptRow,
    booked: BookedCost,
  ): Promise<void> {
    const { outcome, costMicrousd } = booked;
    const op = await this.operations.lockOperation(
      tx,
      fin,
      attempt.operationId,
    );
    if (op === undefined) {
      throw new Error('an attempt without its operation');
    }
    await this.settlements.markSettled(tx, attempt.id, booked);
    const allocation = await this.allocations.lockAllocation(
      tx,
      op.id,
      attempt,
    );
    if (allocation === undefined) {
      throw new Error('an attempt without its allocation');
    }
    await this.allocations.changeAllocation(
      tx,
      fin,
      { op, allocation },
      {
        settledMicrousd: allocation.settledMicrousd + costMicrousd,
        reservedMicrousd: allocation.reservedMicrousd - attempt.amountMicrousd,
      },
    );
    await this.settlements.appendEntry(tx, attempt.id, {
      seq: 1,
      deltaMicrousd: costMicrousd,
      effectId: outcome.effectId,
      costUsd: booked.costUsd,
      basis: booked.costBasis,
      measurements: outcome.measurements,
      priceList: outcome.priceList,
    });
  }

  /**
   * Replaces an estimated cost with the reported one and notes the difference for every total
   * (USG-178). The one way a settled cost changes, whether the figure comes from the provider's
   * record or in a report (USG-165).
   */
  private async writeCorrection(
    tx: Tx,
    fin: FinanceLock,
    attempt: AttemptRow,
    { corrected, named }: Correction,
  ): Promise<void> {
    const { costUsd, deltaMicrousd, measurements } = corrected;
    const op = await this.operations.lockOperation(
      tx,
      fin,
      attempt.operationId,
    );
    const allocation = await this.allocations.lockAllocation(
      tx,
      attempt.operationId,
      attempt,
    );
    if (op === undefined || allocation === undefined) {
      throw new Error('an attempt without its operation or allocation');
    }
    await this.settlements.markCorrected(tx, attempt.id, corrected);
    await this.allocations.changeAllocation(
      tx,
      fin,
      { op, allocation },
      {
        settledMicrousd: allocation.settledMicrousd + deltaMicrousd,
      },
    );
    // A reported cost never changes, so an attempt has one correction, after its charge (USG-249).
    await this.settlements.appendEntry(tx, attempt.id, {
      seq: 2,
      deltaMicrousd,
      effectId: named.effectId,
      costUsd,
      basis: 'reported',
      measurements,
      priceList: named.priceList,
    });
  }
}
