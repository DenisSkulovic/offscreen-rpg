import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '../finance/finance-lock.state.js';
import {
  denied,
  type Conflict,
  type Refusal,
} from '../finance/refusal.types.js';
import {
  bindInput,
  closeInput,
  type BindInput,
  type CloseInput,
} from './operation.schema.js';
import type { LedgerRepository } from '../ledger/ledger.repository.js';
import type { AllocationRow } from '../ledger/ledger.types.js';
import type { MeterRepository } from '../meters/meter.repository.js';
import { describePosition, type Route } from '../meters/meter.rules.js';
import type { OperationRepository } from './operation.repository.js';
import {
  decideBinding,
  decideClosing,
  releasedOnRoute,
} from './operation.rules.js';

type Released = readonly (Route & { readonly amount: bigint })[];

/**
 * Operations: one task's pre-authorization, from binding to clearance (USG-14, USG-15,
 * USG-33, USG-34). Opening is admission's.
 */
export class OperationService {
  constructor(
    private readonly operations: OperationRepository,
    private readonly ledger: Pick<
      LedgerRepository,
      'lockOperation' | 'updateAllocation'
    >,
    private readonly meters: MeterRepository,
  ) {}

  /** USG-14: binds an open operation to one execution, once. */
  async bindExecution(
    tx: Tx,
    fin: FinanceLock,
    input: BindInput,
  ): Promise<{ readonly status: 'bound' } | Refusal | Conflict> {
    fin.assertHolds(tx);
    const parsed = bindInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { operationId, execution } = parsed.data;
    const decided = decideBinding(
      await this.ledger.lockOperation(tx, operationId),
      execution,
    );
    if (decided.write) {
      await this.operations.bindExecution(tx, operationId, execution);
    }
    return decided.answer;
  }

  /** USG-33: closes an open operation, releasing what was never sent. */
  async closeOperation(
    tx: Tx,
    fin: FinanceLock,
    input: CloseInput,
  ): Promise<{ readonly status: 'closed' } | Refusal | Conflict> {
    fin.assertHolds(tx);
    const parsed = closeInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const { operationId, execution, outcome } = parsed.data;
    const decided = decideClosing(
      await this.ledger.lockOperation(tx, operationId),
      { execution, outcome },
    );
    if (decided.write) {
      await this.releaseAndClose(tx, operationId, outcome);
    }
    return decided.answer;
  }

  private async releaseAndClose(
    tx: Tx,
    operationId: string,
    outcome: 'delivered' | 'failed',
  ): Promise<void> {
    const released = await this.operations.releaseReserved(tx, operationId);
    const allocations = await this.operations.lockAllocations(tx, operationId);
    const closed = await this.operations.markClosed(tx, operationId, outcome);
    for (const before of allocations) {
      const after = await this.returnToAllocation(tx, before, released);
      await this.meters.moveMeters(tx, {
        op: closed,
        route: before,
        before: describePosition({ closed: false }, before),
        after: describePosition({ closed: closed.closedAt !== null }, after),
      });
    }
  }

  /** Takes the released attempts of this allocation's route out of its reserved amount. */
  private async returnToAllocation(
    tx: Tx,
    allocation: AllocationRow,
    released: Released,
  ): Promise<AllocationRow> {
    const amount = releasedOnRoute(allocation, released);
    return amount === 0n
      ? allocation
      : this.ledger.updateAllocation(tx, allocation, {
          reservedMicrousd: allocation.reservedMicrousd - amount,
        });
  }
}
