import type { Tx } from '@offscreen/db';
import type { AccountService } from '../../allowance/accounts/account.service.js';
import type { ClosingOutcome } from '../../db/tables/column.table.js';
import type { DatabaseClockRepository } from '../../db/database-clock.repository.js';
import type { FinanceLock } from '../../transaction/finance-lock.state.js';
import { refused } from '../../transaction/refusal.rules.js';
import type { Conflict, Refusal } from '../../transaction/refusal.rules.js';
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
} from './operation.rules.js';
import type { Deliverability } from './operation.rules.js';
import {
  bindInput,
  closeInput,
  deliverabilityInput,
  headroomInput,
  openInput,
} from './operation.schema.js';
import type {
  BindInput,
  CloseInput,
  DeliverabilityInput,
  HeadroomInput,
  OpenInput,
} from './operation.schema.js';

type Opened =
  | { readonly kind: 'opened' | 'existing'; readonly operationId: string }
  | Refusal
  | Conflict;

/**
 * One task's budget. Opening holds every allocation against every applicable limit at once, or
 * refuses and writes nothing (USG-9, USG-120); then it is bound to one execution and closed once
 * (USG-14, USG-33), and says whether its result may be delivered (USG-58).
 */
export class OperationService {
  constructor(
    private readonly operations: OperationRepository,
    private readonly allocations: AllocationRepository,
    private readonly accounts: Pick<AccountService, 'checkSpending'>,
    private readonly limits: Pick<LimitService, 'checkFit'>,
    private readonly clock: Pick<DatabaseClockRepository, 'readTime'>,
  ) {}

  /** Holds every allocation against every applicable limit, or refuses (USG-9, USG-113). */
  async openOperation(
    tx: Tx,
    fin: FinanceLock,
    input: OpenInput,
  ): Promise<Opened> {
    fin.assertHolds(tx);
    // Read once, after the lock is held: an earlier time could belong to a window that has passed (USG-63).
    const at = await this.clock.readTime(tx);
    const parsed = openInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const open = parsed.data;
    const deadline = new Date(open.deadline).toISOString();
    const replay = replayedOpening(
      await this.operations.findByTaskKey(tx, {
        taskKey: open.taskKey,
        deadline,
      }),
      open,
    );
    if (replay !== undefined) {
      return replay;
    }
    const admitted = await this.checkAdmission(tx, open, at);
    if ('kind' in admitted) {
      return admitted;
    }
    const op = await this.operations.insertOperation(tx, open, {
      deadline,
      at,
      windows: windowsToJoin(admitted.counted, at),
    });
    await this.allocations.insertAllocations(tx, op, open.allocations);
    return { kind: 'opened', operationId: op.id };
  }

  /** Whether an operation with these allocations would be admitted now; writes nothing (USG-12, USG-124). */
  async checkHeadroom(
    tx: Tx,
    fin: FinanceLock,
    input: HeadroomInput,
  ): Promise<{ readonly kind: 'ok' } | Refusal> {
    fin.assertHolds(tx);
    const at = await this.clock.readTime(tx);
    const parsed = headroomInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const admitted = await this.checkAdmission(tx, parsed.data, at);
    return 'kind' in admitted ? admitted : { kind: 'ok' };
  }

  /** Binds an open operation to one execution, once (USG-14). */
  async bindExecution(
    tx: Tx,
    fin: FinanceLock,
    input: BindInput,
  ): Promise<{ readonly kind: 'bound' } | Refusal | Conflict> {
    fin.assertHolds(tx);
    const parsed = bindInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { operationId, execution } = parsed.data;
    const decided = decideBinding(
      await this.operations.lockOperation(tx, operationId),
      execution,
    );
    if (decided.write) {
      await this.operations.bindExecution(tx, parsed.data);
    }
    return decided.answer;
  }

  /** Closes an open operation, releasing what was never sent (USG-33, USG-199). */
  async closeOperation(
    tx: Tx,
    fin: FinanceLock,
    input: CloseInput,
  ): Promise<{ readonly kind: 'closed' } | Refusal | Conflict> {
    fin.assertHolds(tx);
    const parsed = closeInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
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

  /** Whether the operation's result may be delivered: nothing of it is reserved or authorized (USG-58). */
  async readDeliverability(
    tx: Tx,
    fin: FinanceLock,
    input: DeliverabilityInput,
  ): Promise<Deliverability | Refusal> {
    fin.assertHolds(tx);
    const parsed = deliverabilityInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    return decideDeliverability(
      await this.operations.findDeliveryFacts(tx, parsed.data.operationId),
    );
  }

  /** A payer that cannot spend is refused before any limit is looked at (USG-13, USG-70). */
  private async checkAdmission(
    tx: Tx,
    asked: Parameters<LimitService['checkFit']>[1],
    at: string,
  ): ReturnType<LimitService['checkFit']> {
    const refusal = await this.accounts.checkSpending(tx, asked.accountId);
    return refusal === undefined
      ? await this.limits.checkFit(tx, asked, at)
      : refused(refusal);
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
        { op: closed, allocation },
        releasedOnRoute(allocation, released),
      );
    }
  }
}
