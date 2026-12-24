import type { Tx } from '@offscreen/db';
import type {
  AttemptRepository,
  AttemptRow,
} from '../attempts/attempt.repository.js';
import type { DatabaseClockRepository } from '../../db/database-clock.repository.js';
import type { FinanceLock } from '../../transaction/finance-lock.state.js';
import {
  conflict,
  denied,
  type Conflict,
  type Refusal,
} from '../../transaction/refusal.rules.js';
import type { AllocationRepository } from '../operations/allocation.repository.js';
import type { OperationRepository } from '../operations/operation.repository.js';
import { decidePostponement, type Postponed } from './reconciliation.rules.js';
import type {
  DueReconciliation,
  SettlementRepository,
} from './settlement.repository.js';
import {
  decideCorrection,
  decideEffect,
  decideSettlement,
  type Corrected,
  type SettlementDecision,
  type SettlementWarning,
} from './settlement.rules.js';
import {
  claimInput,
  correctInput,
  effectInput,
  postponeInput,
  settleInput,
  type ClaimInput,
  type CorrectInput,
  type EffectInput,
  type PostponeInput,
  type Outcome,
  type SettleInput,
} from './settlement.schema.js';

export interface Settled {
  readonly status: 'settled';
  readonly warnings: readonly SettlementWarning[];
}

type Claimed =
  | {
      readonly status: 'claimed';
      readonly attempts: readonly DueReconciliation[];
    }
  | Refusal;

type CorrectionAnswer =
  | {
      readonly status: 'corrected';
      readonly costMicrousd: bigint;
      readonly deltaMicrousd: bigint;
    }
  | { readonly status: 'existing' }
  | Conflict
  | Refusal;

/**
 * What a provider call cost: the provider's identity for its effect, then its cost, reported or
 * estimated (USG-22 to USG-29), and reconciling an estimate with the provider's record (USG-73 to
 * USG-75): which records are due, the one correction and when a record is read again. The caller
 * reads the records.
 */
export class SettlementService {
  constructor(
    private readonly settlements: SettlementRepository,
    private readonly attempts: AttemptRepository,
    private readonly operations: OperationRepository,
    private readonly allocations: AllocationRepository,
    private readonly clock: DatabaseClockRepository,
  ) {}

  /** USG-24: the provider's identity for a call's effect, before its cost is known. */
  async recordEffect(
    tx: Tx,
    fin: FinanceLock,
    input: EffectInput,
  ): Promise<{ readonly status: 'recorded' | 'claimed' } | Refusal> {
    fin.assertHolds(tx);
    const parsed = effectInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { attemptId, effectId } = parsed.data;
    const attempt = await this.attempts.lockAttempt(tx, attemptId);
    if (attempt === undefined) {
      return denied('attempt_missing');
    }
    const decided = decideEffect(
      attempt,
      await this.settlements.isEffectClaimed(tx, attempt, effectId),
    );
    if (decided.write) {
      await this.settlements.recordEffectId(tx, attempt.id, effectId);
    }
    return decided.answer;
  }

  /** USG-22 to USG-29: what a provider call cost. */
  async settleAttempt(
    tx: Tx,
    fin: FinanceLock,
    input: SettleInput,
  ): Promise<Settled | Refusal> {
    fin.assertHolds(tx);
    const parsed = settleInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { attemptId, outcome } = parsed.data;
    const attempt = await this.attempts.lockAttempt(tx, attemptId);
    if (attempt === undefined) {
      return denied('attempt_missing');
    }
    const decided = decideSettlement(
      attempt,
      outcome,
      outcome.effectId !== null &&
        (await this.settlements.isEffectClaimed(tx, attempt, outcome.effectId)),
    );
    if (decided.kind === 'refused') {
      return denied(decided.reason);
    }
    await this.writeDecision(tx, attempt, decided);
    return { status: 'settled', warnings: decided.warnings };
  }

  /**
   * USG-73: takes the due reads, the longest due first. Usage's lock orders two claims, and the
   * second finds the first one's reads moved ahead.
   */
  async claimReconciliations(
    tx: Tx,
    fin: FinanceLock,
    input: ClaimInput,
  ): Promise<Claimed> {
    fin.assertHolds(tx);
    const parsed = claimInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { provider, limit, claimSeconds } = parsed.data;
    const attempts = await this.settlements.findDue(tx, provider, limit);
    if (attempts.length > 0) {
      await this.settlements.postponeClaimed(
        tx,
        attempts.map((a) => a.attemptId),
        claimSeconds,
      );
    }
    return { status: 'claimed', attempts };
  }

  /** USG-74: replaces an estimated cost with the one the provider reported. */
  async correctAttempt(
    tx: Tx,
    fin: FinanceLock,
    input: CorrectInput,
  ): Promise<CorrectionAnswer> {
    fin.assertHolds(tx);
    const parsed = correctInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { attemptId, measurements } = parsed.data;
    const attempt = await this.attempts.lockAttempt(tx, attemptId);
    if (attempt === undefined) {
      return denied('attempt_missing');
    }
    const decided = decideCorrection(attempt, parsed.data.costUsd);
    if (decided.kind === 'refused') {
      return denied(decided.reason);
    }
    if (decided.kind !== 'corrected') {
      return decided.kind === 'conflict' ? conflict : { status: 'existing' };
    }
    const { costMicrousd, deltaMicrousd } = decided;
    const { effectId } = attempt;
    await this.writeCorrection(
      tx,
      attempt,
      { ...decided, effectId, measurements },
      { effectId },
    );
    return { status: 'corrected', costMicrousd, deltaMicrousd };
  }

  /** USG-75: when the record is read again, after a read that gave no cost for this attempt. */
  async postponeReconciliation(
    tx: Tx,
    fin: FinanceLock,
    input: PostponeInput,
  ): Promise<Postponed | Refusal> {
    fin.assertHolds(tx);
    const parsed = postponeInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const attempt = await this.attempts.lockAttempt(tx, parsed.data.attemptId);
    if (attempt === undefined) {
      return denied('attempt_missing');
    }
    const { answer, write } = decidePostponement(attempt, {
      now: Date.parse(await this.clock.readTime(tx)),
      otherIdentity: parsed.data.otherIdentity === true,
    });
    if (write) {
      await this.settlements.setNextRead(
        tx,
        attempt.id,
        answer.status === 'postponed' ? answer.readAfter : null,
      );
    }
    return answer;
  }

  private async writeDecision(
    tx: Tx,
    attempt: AttemptRow,
    decided: Exclude<SettlementDecision, { kind: 'refused' }>,
  ): Promise<void> {
    if (decided.kind === 'booked') {
      await this.writeBooked(tx, attempt, decided);
    } else if (decided.kind === 'corrected') {
      const { measurements, effectId, priceList } = decided.outcome;
      await this.writeCorrection(
        tx,
        attempt,
        { ...decided, measurements },
        { effectId, priceList },
      );
    } else if (decided.learnedEffectId !== null) {
      await this.settlements.learnEffectId(
        tx,
        attempt.id,
        decided.learnedEffectId,
      );
    }
  }

  /** USG-22, USG-25: books the cost and returns the rest of the reservation. */
  private async writeBooked(
    tx: Tx,
    attempt: AttemptRow,
    booked: Extract<SettlementDecision, { kind: 'booked' }>,
  ): Promise<void> {
    const { outcome, costMicrousd } = booked;
    const op = await this.operations.lockOperation(tx, attempt.operationId);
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
    await this.allocations.changeAllocation(tx, op, allocation, {
      settledMicrousd: allocation.settledMicrousd + costMicrousd,
      reservedMicrousd: allocation.reservedMicrousd - attempt.amountMicrousd,
    });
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
   * USG-74: replaces an estimated cost with the reported one and moves every total by the
   * difference. The one way a settled cost changes, whether the figure comes from the provider's
   * record or in a report (USG-27).
   */
  private async writeCorrection(
    tx: Tx,
    attempt: AttemptRow,
    corrected: Corrected,
    /** What the record says was named with the cost. */
    named: Pick<Outcome, 'effectId' | 'priceList'>,
  ): Promise<void> {
    const { costUsd, deltaMicrousd, measurements } = corrected;
    const op = await this.operations.lockOperation(tx, attempt.operationId);
    const allocation = await this.allocations.lockAllocation(
      tx,
      attempt.operationId,
      attempt,
    );
    if (op === undefined || allocation === undefined) {
      throw new Error('an attempt without its operation or allocation');
    }
    await this.settlements.markCorrected(tx, attempt.id, corrected);
    await this.allocations.changeAllocation(tx, op, allocation, {
      settledMicrousd: allocation.settledMicrousd + deltaMicrousd,
    });
    // A reported cost never changes, so an attempt has one correction, after its charge.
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
