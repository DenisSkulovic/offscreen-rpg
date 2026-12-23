import type { Tx } from '@offscreen/db';
import type { MeterRepository } from '../meters/meter.repository.js';
import { describePosition } from '../meters/meter.rules.js';
import type { LedgerRepository } from './ledger.repository.js';
import type { AllocationRow, OperationRow } from './ledger.types.js';

/** Changes one allocation's money and moves the meters with it, in the same transaction (USG-38). */
export class AllocationMoneyService {
  constructor(
    private readonly ledger: Pick<LedgerRepository, 'updateAllocation'>,
    private readonly meters: MeterRepository,
  ) {}

  /** The operation must already be locked. */
  async changeAllocation(
    tx: Tx,
    op: OperationRow,
    before: AllocationRow,
    set: { settledMicrousd?: bigint; reservedMicrousd?: bigint },
  ): Promise<AllocationRow> {
    const after = await this.ledger.updateAllocation(tx, before, set);
    const state = { closed: op.closedAt !== null };
    await this.meters.moveMeters(tx, {
      op,
      route: after,
      before: describePosition(state, before),
      after: describePosition(state, after),
    });
    return after;
  }
}
