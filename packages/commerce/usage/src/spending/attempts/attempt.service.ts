import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '../../transaction/finance-lock.state.js';
import { refused } from '../../transaction/refusal.rules.js';
import type { Conflict, Refusal } from '../../transaction/refusal.rules.js';
import {
  attemptClearanceInput,
  attemptInput,
  releaseInput,
  reserveInput,
} from './attempt.schema.js';
import type {
  AttemptClearanceInput,
  AttemptInput,
  ReleaseInput,
  ReserveInput,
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
} from './attempt.rules.js';
import type { AttemptClearance, Reservation } from './attempt.rules.js';

type Reserved =
  | { readonly kind: 'reserved' | 'existing'; readonly attemptId: string }
  | Refusal
  | Conflict;

interface Owned {
  readonly attempt: AttemptRow;
  readonly op: OperationRow;
}

/**
 * One provider call before its cost is known: reserved inside the allocation of its route (USG-16),
 * authorized once (USG-19) or released (USG-21, USG-143), and whether it is clear (USG-56).
 * Settlement is `SettlementService`'s.
 */
export class AttemptService {
  constructor(
    private readonly attempts: AttemptRepository,
    private readonly operations: OperationRepository,
    private readonly allocations: AllocationRepository,
    private readonly accounts: AccountService,
  ) {}

  /** Reserves the quoted amount for one provider call, or verifies an earlier reservation (USG-16, USG-57). */
  async reserveAttempt(
    tx: Tx,
    fin: FinanceLock,
    input: ReserveInput,
  ): Promise<Reserved> {
    fin.assertHolds(tx);
    const parsed = reserveInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const call = parsed.data;
    if (call.expect === 'existing') {
      return await this.verifyReservation(tx, fin, call);
    }
    const op = await this.lockBoundOperation(tx, fin, call);
    if ('kind' in op) {
      return op;
    }
    const existing = await this.attempts.findByKey(tx, call);
    const replay = replayedReservation(
      existing && { ...existing, attemptId: existing.id },
      call,
    );
    return replay ?? (await this.reserveNew(tx, fin, op, call));
  }

  /** The one transition that permits a send (USG-19, USG-139). */
  async authorizeAttempt(
    tx: Tx,
    fin: FinanceLock,
    input: AttemptInput,
  ): Promise<{ readonly kind: 'authorized' | 'not_reserved' } | Refusal> {
    fin.assertHolds(tx);
    const parsed = attemptInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const owned = await this.lockOwnAttempt(tx, fin, parsed.data);
    if ('kind' in owned) {
      return owned;
    }
    const { attempt, op } = owned;
    const decided = decideAuthorization(
      attempt,
      op,
      await this.accounts.checkAuthorization(tx, op.accountId),
    );
    if (decided.write) {
      await this.attempts.markAuthorized(tx, attempt.id);
    }
    return decided.answer;
  }

  /** Returns an attempt's amount to its operation; an authorized one only on proof it was not sent (USG-21, USG-144). */
  async releaseAttempt(
    tx: Tx,
    fin: FinanceLock,
    input: ReleaseInput,
  ): Promise<{ readonly kind: 'released' | 'not_reserved' } | Refusal> {
    fin.assertHolds(tx);
    const parsed = releaseInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    const owned = await this.lockOwnAttempt(tx, fin, parsed.data);
    if ('kind' in owned) {
      return owned;
    }
    const decided = decideRelease(owned.attempt, parsed.data.notSent === true);
    if (decided.write) {
      await this.returnReservation(tx, fin, owned);
    }
    return decided.answer;
  }

  /** Whether one exact physical attempt is settled, and what is known of it (USG-56). */
  async readAttemptClearance(
    tx: Tx,
    fin: FinanceLock,
    input: AttemptClearanceInput,
  ): Promise<AttemptClearance | Refusal> {
    fin.assertHolds(tx);
    const parsed = attemptClearanceInput.safeParse(input);
    if (!parsed.success) {
      return refused('invalid_input');
    }
    return decideAttemptClearance(
      await this.attempts.findBoundAttempt(tx, parsed.data),
    );
  }

  /** The stored reservation when it is still reserved and matches the call, else a refusal; allocates nothing (USG-57, USG-138). */
  private async verifyReservation(
    tx: Tx,
    fin: FinanceLock,
    call: Reservation,
  ): Promise<Reserved> {
    const found = await this.attempts.findByKey(tx, call);
    const attempt = found && (await this.attempts.lockAttempt(tx, found.id));
    const op =
      attempt &&
      (await this.operations.lockOperation(tx, fin, attempt.operationId));
    return verifiedReservation(
      attempt && { ...attempt, attemptId: attempt.id },
      op?.execution,
      call,
    );
  }

  /** The operation, when `execution` is its bound execution (USG-15). */
  private async lockBoundOperation(
    tx: Tx,
    fin: FinanceLock,
    {
      operationId,
      execution,
    }: { readonly operationId: string; readonly execution: string },
  ): Promise<OperationRow | Refusal> {
    return boundTo(
      await this.operations.lockOperation(tx, fin, operationId),
      execution,
    );
  }

  private async reserveNew(
    tx: Tx,
    fin: FinanceLock,
    op: OperationRow,
    call: Reservation,
  ): Promise<Reserved> {
    const allocation = allocationToReserve({
      op,
      allocation: await this.allocations.lockAllocation(tx, op.id, call),
      payer: await this.accounts.checkSpending(tx, op.accountId),
      amountMicrousd: call.amountMicrousd,
    });
    if ('kind' in allocation) {
      return allocation;
    }
    const attemptId = await this.attempts.insertReserved(tx, op, call);
    await this.allocations.changeAllocation(
      tx,
      fin,
      { op, allocation },
      {
        reservedMicrousd: allocation.reservedMicrousd + call.amountMicrousd,
      },
    );
    await this.operations.countAttempt(tx, op);
    return { kind: 'reserved', attemptId };
  }

  /** The attempt and its bound operation, or why the caller may not act on them. */
  private async lockOwnAttempt(
    tx: Tx,
    fin: FinanceLock,
    { attemptId, execution }: AttemptInput,
  ): Promise<Owned | Refusal> {
    const attempt = await this.attempts.lockAttempt(tx, attemptId);
    if (attempt === undefined) {
      return refused('attempt_missing');
    }
    const op = await this.lockBoundOperation(tx, fin, {
      operationId: attempt.operationId,
      execution,
    });
    return 'kind' in op ? op : { attempt, op };
  }

  private async returnReservation(
    tx: Tx,
    fin: FinanceLock,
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
    await this.allocations.changeAllocation(
      tx,
      fin,
      { op, allocation },
      {
        reservedMicrousd: allocation.reservedMicrousd - attempt.amountMicrousd,
      },
    );
  }
}
