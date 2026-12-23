import type { Tx } from '@offscreen/db';
import type { AllocationMoneyService } from '../ledger/allocation-money.service.js';
import type { LedgerRepository } from '../ledger/ledger.repository.js';
import type { AttemptRow } from '../ledger/ledger.types.js';
import type { SettlementRepository } from './settlement.repository.js';
import type { Corrected } from './settlement.rules.js';

/**
 * USG-74: replaces an estimated cost with the reported one and moves every total by the difference.
 * The one way a settled cost changes, whether the figure comes from the provider's record or in a
 * report (USG-27).
 */
export class CostCorrectionService {
  constructor(
    private readonly ledger: LedgerRepository,
    private readonly settlements: SettlementRepository,
    private readonly money: AllocationMoneyService,
  ) {}

  async writeCorrection(
    tx: Tx,
    attempt: AttemptRow,
    corrected: Corrected,
  ): Promise<void> {
    const { outcome, deltaMicrousd } = corrected;
    const op = await this.ledger.lockOperation(tx, attempt.operationId);
    const allocation = await this.ledger.lockAllocation(
      tx,
      attempt.operationId,
      attempt,
    );
    if (op === undefined || allocation === undefined) {
      throw new Error('an attempt without its operation or allocation');
    }
    await this.settlements.markCorrected(tx, attempt.id, corrected);
    await this.money.changeAllocation(tx, op, allocation, {
      settledMicrousd: allocation.settledMicrousd + deltaMicrousd,
    });
    // A reported cost never changes, so an attempt has one correction, after its charge.
    await this.settlements.appendEntry(tx, attempt.id, outcome, {
      seq: 2,
      deltaMicrousd,
    });
  }
}
