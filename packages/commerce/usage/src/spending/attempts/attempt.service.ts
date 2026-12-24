import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '../../transaction/finance-lock.state.js';
import {
  denied,
  type Conflict,
  type Refusal,
} from '../../transaction/refusal.rules.js';
import {
  attemptClearanceInput,
  attemptInput,
  releaseInput,
  reserveInput,
  type AttemptClearanceInput,
  type AttemptInput,
  type ReleaseInput,
  type ReserveInput,
} from './attempt.schema.js';
import type { AccountService } from '../../allowance/accounts/account.service.js';
import type { AllocationRepository } from '../operations/allocation.repository.js';
import type {
  OperationRepository,
  OperationRow,
} from '../operations/operation.repository.js';
import { boundTo } from '../operations/operation.rules.js';
import type { AttemptRepository, AttemptRow } from './attempt.repository.js';
import {
  allocationToReserve,
  decideAttemptClearance,
  decideAuthorization,
  decideRelease,
  replayedReservation,
  verifiedReservation,
  type AttemptClearance,
  type Reservation,
} from './attempt.rules.js';

type Reserved =
  | { readonly status: 'reserved' | 'existing'; readonly attemptId: string }
  | Refusal
  | Conflict;

interface Owned {
  readonly attempt: AttemptRow;
  readonly op: OperationRow;
}

/**
 * One provider call before its cost is known: reserved inside the allocation of its route,
 * authorized once, or released (USG-16 to USG-21), and whether it is clear (USG-56). Settlement is
 * `SettlementService`'s.
 */
export class AttemptService {
  constructor(
    private readonly attempts: AttemptRepository,
    private readonly operations: OperationRepository,
    private readonly allocations: AllocationRepository,
    private readonly accounts: AccountService,
  ) {}

  /** USG-16 to USG-18, USG-57: reserves the quoted amount for one provider call. */
  async reserveAttempt(
    tx: Tx,
    fin: FinanceLock,
    input: ReserveInput,
  ): Promise<Reserved> {
    fin.assertHolds(tx);
    const parsed = reserveInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const call = parsed.data;
    if (call.expect === 'existing') {
      return this.verifyReservation(tx, call);
    }
    const op = await this.lockBoundOperation(
      tx,
      call.operationId,
      call.execution,
    );
    if ('status' in op) {
      return op;
    }
    // USG-18: the earlier reservation under this attempt key, if there is one.
    const existing = await this.attempts.findByKey(tx, op.id, call.attemptKey);
    const replay = replayedReservation(
      existing && { ...existing, attemptId: existing.id },
      call,
    );
    return replay ?? this.reserveNew(tx, op, call);
  }

  /** USG-19, USG-20: the one transition that permits a send. */
  async authorizeAttempt(
    tx: Tx,
    fin: FinanceLock,
    input: AttemptInput,
  ): Promise<{ readonly status: 'authorized' | 'not_reserved' } | Refusal> {
    fin.assertHolds(tx);
    const parsed = attemptInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const owned = await this.lockOwnAttempt(tx, parsed.data);
    if ('status' in owned) {
      return owned;
    }
    const { attempt, op } = owned;
    const decided = decideAuthorization(
      attempt,
      op,
      await this.accounts.readSpendingRefusal(tx, op.accountId),
    );
    if (decided.write) {
      await this.attempts.markAuthorized(tx, attempt.id);
    }
    return decided.answer;
  }

  /** USG-21: returns an attempt's amount to its operation; an authorized one only on proof it was not sent. */
  async releaseAttempt(
    tx: Tx,
    fin: FinanceLock,
    input: ReleaseInput,
  ): Promise<{ readonly status: 'released' | 'not_reserved' } | Refusal> {
    fin.assertHolds(tx);
    const parsed = releaseInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const owned = await this.lockOwnAttempt(tx, parsed.data);
    if ('status' in owned) {
      return owned;
    }
    const decided = decideRelease(owned.attempt, parsed.data.notSent === true);
    if (decided.write) {
      await this.returnReservation(tx, owned);
    }
    return decided.answer;
  }

  /** USG-56: whether one exact physical attempt is settled, and what is known of it. */
  async attemptClearance(
    tx: Tx,
    fin: FinanceLock,
    input: AttemptClearanceInput,
  ): Promise<AttemptClearance | Refusal> {
    fin.assertHolds(tx);
    const parsed = attemptClearanceInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    return decideAttemptClearance(
      await this.attempts.findBoundAttempt(tx, parsed.data),
    );
  }

  /** USG-57: the stored reservation when it is still reserved and matches the call, else a refusal. Allocates nothing. */
  private async verifyReservation(tx: Tx, call: Reservation) {
    const found = await this.attempts.findByKey(
      tx,
      call.operationId,
      call.attemptKey,
    );
    const attempt = found && (await this.attempts.lockAttempt(tx, found.id));
    const op =
      attempt && (await this.operations.lockOperation(tx, attempt.operationId));
    return verifiedReservation(
      attempt && { ...attempt, attemptId: attempt.id },
      op?.execution,
      call,
    );
  }

  private async reserveNew(
    tx: Tx,
    op: OperationRow,
    call: Reservation,
  ): Promise<Reserved> {
    const allocation = allocationToReserve({
      op,
      allocation: await this.allocations.lockAllocation(tx, op.id, call),
      payer: await this.accounts.readSpendingRefusal(tx, op.accountId),
      amountMicrousd: call.amountMicrousd,
    });
    if ('status' in allocation) {
      return allocation;
    }
    const attemptId = await this.attempts.insertReserved(tx, op, call);
    await this.allocations.changeAllocation(tx, op, allocation, {
      reservedMicrousd: allocation.reservedMicrousd + call.amountMicrousd,
    });
    await this.operations.countAttempt(tx, op);
    return { status: 'reserved', attemptId };
  }

  /** The operation, when `execution` is its bound execution (USG-15). */
  private async lockBoundOperation(
    tx: Tx,
    operationId: string,
    execution: string,
  ): Promise<OperationRow | Refusal> {
    return boundTo(
      await this.operations.lockOperation(tx, operationId),
      execution,
    );
  }

  /** The attempt and its bound operation, or why the caller may not act on them. */
  private async lockOwnAttempt(
    tx: Tx,
    { attemptId, execution }: { attemptId: string; execution: string },
  ): Promise<Owned | Refusal> {
    const attempt = await this.attempts.lockAttempt(tx, attemptId);
    if (attempt === undefined) {
      return denied('attempt_missing');
    }
    const op = await this.lockBoundOperation(
      tx,
      attempt.operationId,
      execution,
    );
    return 'status' in op ? op : { attempt, op };
  }

  private async returnReservation(
    tx: Tx,
    { attempt, op }: Owned,
  ): Promise<void> {
    await this.attempts.markReleased(tx, attempt.id);
    const allocation = await this.allocations.lockAllocation(
      tx,
      op.id,
      attempt,
    );
    if (allocation === undefined) {
      throw new Error('an attempt without its allocation');
    }
    await this.allocations.changeAllocation(tx, op, allocation, {
      reservedMicrousd: allocation.reservedMicrousd - attempt.amountMicrousd,
    });
  }
}
