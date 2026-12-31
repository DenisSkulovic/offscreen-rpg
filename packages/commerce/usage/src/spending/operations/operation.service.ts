import type { Executor, Tx } from '@offscreen/db';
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
  countRefusal,
  decideBinding,
  decideClosing,
  decideDeliverability,
  releasedOnRoute,
  replayedOpening,
  windowsToJoin,
} from './operation.rules.js';
import type { Deliverability, Opening } from './operation.rules.js';
import {
  bindInput,
  closeInput,
  deliverabilityInput,
  checkOpeningInput,
  openInput,
} from './operation.schema.js';
import type {
  BindInput,
  CloseInput,
  DeliverabilityInput,
  CheckOpeningInput,
  OpenInput,
} from './operation.schema.js';

type Opened =
  | { readonly kind: 'opened' | 'existing'; readonly operationId: string }
  | Refusal
  | Conflict;

/**
 * One task's budget. It is opened while every limit of its routes has something left, or refused
 * with nothing written (USG-291, USG-120); then it is bound to one execution and closed once
 * (USG-14, USG-33), and says whether its result may be delivered (USG-58).
 */
export class OperationService {
  constructor(
    private readonly operations: OperationRepository,
    private readonly allocations: AllocationRepository,
    private readonly accounts: Pick<
      AccountService,
      'findPayer' | 'checkSpending' | 'holdAccount'
    >,
    private readonly limits: Pick<LimitService, 'checkFit'>,
    private readonly clock: Pick<DatabaseClockRepository, 'readTime'>,
  ) {}

  /** Opens the operation with all its allocations, or refuses (USG-113, USG-291). */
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
    await this.accounts.holdAccount(tx, open.accountId);
    const admitted = await this.checkAdmission(
      tx,
      { ...open, routes: open.allocations },
      at,
    );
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

  /**
   * Whether an operation of this purpose on these routes would be opened now for the user (USG-294).
   * Advice: it reads committed state, takes no lock and writes nothing (USG-124, USG-286).
   */
  async checkOpening(
    db: Executor,
    input: CheckOpeningInput,
  ): Promise<{ readonly kind: 'ok' } | Refusal> {
    const at = await this.clock.readTime(db);
    const parsed = checkOpeningInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const { userId, ...asked } = parsed.data;
    const accountId = await this.accounts.findPayer(db, userId);
    if (accountId === undefined) {
      return refused('payer_missing');
    }
    const admitted = await this.checkAdmission(db, { accountId, ...asked }, at);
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

  /**
   * A payer that cannot spend is refused before any limit is looked at, and a used-up limit is
   * named before too many open (USG-13, USG-70, USG-287).
   */
  private async checkAdmission(
    db: Executor,
    asked: Parameters<LimitService['checkFit']>[1] & Pick<Opening, 'purpose'>,
    at: string,
  ): ReturnType<LimitService['checkFit']> {
    const refusal = await this.accounts.checkSpending(db, asked.accountId);
    if (refusal !== undefined) {
      return refused(refusal);
    }
    // Before the limits: a step that ends in between is then counted, spent or both (USG-292).
    const open = await this.operations.countOpen(db, asked, at);
    const fit = await this.limits.checkFit(db, asked, at);
    if ('kind' in fit) {
      return fit;
    }
    const tooMany = countRefusal(open);
    return tooMany === undefined ? fit : refused(tooMany);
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
