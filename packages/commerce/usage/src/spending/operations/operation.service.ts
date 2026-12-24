import type { Tx } from '@offscreen/db';
import type { AccountService } from '../../allowance/accounts/account.service.js';
import type { ClosingOutcome } from '../../db/tables/column.table.js';
import type { DatabaseClockRepository } from '../../db/database-clock.repository.js';
import type { FinanceLock } from '../../transaction/finance-lock.state.js';
import {
  denied,
  type Conflict,
  type Refusal,
} from '../../transaction/refusal.rules.js';
import type { LimitService } from '../../allowance/limits/limit.service.js';
import type { AllocationRepository } from './allocation.repository.js';
import type { OperationRepository } from './operation.repository.js';
import {
  decideBinding,
  decideClosing,
  decideDeliverability,
  releasedOnRoute,
  replayedOpening,
  windowsToJoin,
  type Deliverability,
} from './operation.rules.js';
import {
  bindInput,
  closeInput,
  deliverabilityInput,
  headroomInput,
  openInput,
  type BindInput,
  type CloseInput,
  type DeliverabilityInput,
  type HeadroomInput,
  type OpenInput,
} from './operation.schema.js';

type Opened =
  | { readonly status: 'opened' | 'existing'; readonly operationId: string }
  | Refusal
  | Conflict;

/**
 * One task's budget. Opening holds every allocation against every applicable limit at once, or
 * refuses and writes nothing (USG-9 to USG-13, USG-64); then it is bound to one execution and
 * closed once (USG-14, USG-15, USG-33), and says whether its result may be delivered (USG-58).
 */
export class OperationService {
  constructor(
    private readonly operations: OperationRepository,
    private readonly allocations: AllocationRepository,
    private readonly accounts: Pick<AccountService, 'readSpendingRefusal'>,
    private readonly limits: Pick<LimitService, 'checkFit'>,
    private readonly clock: Pick<DatabaseClockRepository, 'readTime'>,
  ) {}

  /** USG-9 to USG-13: holds every allocation against every applicable limit, or refuses. */
  async openOperation(
    tx: Tx,
    fin: FinanceLock,
    input: OpenInput,
  ): Promise<Opened> {
    fin.assertHolds(tx);
    // USG-63: the admission time is read once, after the lock is held.
    const at = await this.clock.readTime(tx);
    const parsed = openInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const open = parsed.data;
    const deadline = new Date(open.deadline).toISOString();
    // USG-11: the answer the task key already has, if it was used.
    const replay = replayedOpening(
      await this.operations.findByTaskKey(tx, open.taskKey, deadline),
      open,
    );
    if (replay !== undefined) {
      return replay;
    }
    const admitted = await this.checkAdmission(tx, open, at);
    if ('status' in admitted) {
      return admitted;
    }
    const op = await this.operations.insertOperation(tx, open, {
      deadline,
      at,
      windows: windowsToJoin(admitted.counted, at),
    });
    await this.allocations.insertAllocations(tx, op, open.allocations);
    return { status: 'opened', operationId: op.id };
  }

  /** USG-12: whether an operation with these allocations would be admitted now. Writes nothing. */
  async checkHeadroom(
    tx: Tx,
    fin: FinanceLock,
    input: HeadroomInput,
  ): Promise<{ readonly status: 'ok' } | Refusal> {
    fin.assertHolds(tx);
    const at = await this.clock.readTime(tx);
    const parsed = headroomInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const admitted = await this.checkAdmission(tx, parsed.data, at);
    return 'status' in admitted ? admitted : { status: 'ok' };
  }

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
      await this.operations.lockOperation(tx, operationId),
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
      await this.operations.lockOperation(tx, operationId),
      { execution, outcome },
    );
    if (decided.write) {
      await this.releaseAndClose(tx, operationId, outcome);
    }
    return decided.answer;
  }

  /** USG-58: whether the operation's result may be delivered: nothing of it is reserved or authorized. */
  async deliverability(
    tx: Tx,
    fin: FinanceLock,
    input: DeliverabilityInput,
  ): Promise<Deliverability | Refusal> {
    fin.assertHolds(tx);
    const parsed = deliverabilityInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    return decideDeliverability(
      await this.operations.readDeliveryFacts(tx, parsed.data.operationId),
    );
  }

  /** USG-13, USG-70: a payer that cannot spend is refused before any limit is looked at. */
  private async checkAdmission(
    tx: Tx,
    asked: Parameters<LimitService['checkFit']>[1],
    at: string,
  ) {
    const refusal = await this.accounts.readSpendingRefusal(
      tx,
      asked.accountId,
    );
    return refusal === undefined
      ? this.limits.checkFit(tx, asked, at)
      : denied(refusal);
  }

  private async releaseAndClose(
    tx: Tx,
    operationId: string,
    outcome: ClosingOutcome,
  ): Promise<void> {
    const released = await this.operations.releaseReserved(tx, operationId);
    const allocations = await this.allocations.lockAllocations(tx, operationId);
    const closed = await this.operations.markClosed(tx, operationId, outcome);
    for (const allocation of allocations) {
      await this.allocations.releaseOnClose(
        tx,
        closed,
        allocation,
        releasedOnRoute(allocation, released),
      );
    }
  }
}
