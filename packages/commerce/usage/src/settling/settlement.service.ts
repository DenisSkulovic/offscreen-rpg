import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '../finance/finance-lock.state.js';
import { denied, type Refusal } from '../finance/refusal.rules.js';
import {
  effectInput,
  settleInput,
  type EffectInput,
  type SettleInput,
} from './settlement.schema.js';
import type { AllocationMoneyService } from '../ledger/allocation-money.service.js';
import type { LedgerRepository } from '../ledger/ledger.repository.js';
import type { AttemptRow } from '../ledger/ledger.types.js';
import type { CostCorrectionService } from './cost-correction.service.js';
import type { SettlementRepository } from './settlement.repository.js';
import {
  decideEffect,
  decideSettlement,
  type SettlementDecision,
  type SettlementWarning,
} from './settlement.rules.js';

export interface Settled {
  readonly status: 'settled';
  readonly warnings: readonly SettlementWarning[];
}

/**
 * The outcome of an authorized provider call: the identity of its effect, then its cost, reported
 * or estimated (USG-22 to USG-29).
 */
export class SettlementService {
  constructor(
    private readonly ledger: LedgerRepository,
    private readonly settlements: SettlementRepository,
    private readonly money: AllocationMoneyService,
    private readonly corrections: CostCorrectionService,
  ) {}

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
    const attempt = await this.ledger.lockAttempt(tx, attemptId);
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
    const attempt = await this.ledger.lockAttempt(tx, attemptId);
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

  private async writeDecision(
    tx: Tx,
    attempt: AttemptRow,
    decided: Exclude<SettlementDecision, { kind: 'refused' }>,
  ): Promise<void> {
    if (decided.kind === 'booked') {
      await this.writeBooked(tx, attempt, decided);
    } else if (decided.kind === 'corrected') {
      await this.corrections.writeCorrection(tx, attempt, decided);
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
    const op = await this.ledger.lockOperation(tx, attempt.operationId);
    if (op === undefined) {
      throw new Error('an attempt without its operation');
    }
    await this.settlements.markSettled(tx, attempt.id, booked);
    const allocation = await this.ledger.lockAllocation(tx, op.id, attempt);
    if (allocation === undefined) {
      throw new Error('an attempt without its allocation');
    }
    await this.money.changeAllocation(tx, op, allocation, {
      settledMicrousd: allocation.settledMicrousd + costMicrousd,
      reservedMicrousd: allocation.reservedMicrousd - attempt.amountMicrousd,
    });
    await this.settlements.appendEntry(tx, attempt.id, outcome, {
      seq: 1,
      deltaMicrousd: costMicrousd,
    });
  }
}
