import type { Tx } from '@offscreen/db';
import type { FinanceLock } from '../finance/finance-lock.state.js';
import {
  denied,
  type Conflict,
  type Refusal,
} from '../finance/refusal.types.js';
import type { DatabaseClockRepository } from '../finance/database-clock.repository.js';
import {
  headroomInput,
  openInput,
  type HeadroomInput,
  type OpenInput,
} from './admission.schema.js';
import type { AccountService } from '../accounts/account.service.js';
import type { LimitService } from '../limits/limit.service.js';
import type { AdmissionRepository } from './admission.repository.js';
import { replayedOpening, windowsToJoin } from './admission.rules.js';

type Opened =
  | { readonly status: 'opened' | 'existing'; readonly operationId: string }
  | Refusal
  | Conflict;

/**
 * Admission (USG-9 to USG-13, USG-63, USG-64): holds every allocation against every
 * applicable limit at once, or refuses and writes nothing. The admission time is read once,
 * after the finance lock is held, by the public operations; the `At` steps take it as an
 * ordinary parameter and read no clock, so a test can place an admission anywhere in time.
 */
export class AdmissionService {
  constructor(
    private readonly accounts: Pick<AccountService, 'readSpendingRefusal'>,
    private readonly limits: Pick<LimitService, 'checkFit'>,
    private readonly openings: AdmissionRepository,
    private readonly clock: Pick<DatabaseClockRepository, 'readTime'>,
  ) {}

  /** USG-63: the admission time is read once, after the lock is held. */
  async openOperation(
    tx: Tx,
    fin: FinanceLock,
    input: OpenInput,
  ): Promise<Opened> {
    fin.assertHolds(tx);
    return this.openOperationAt(tx, fin, input, await this.clock.readTime(tx));
  }

  /** USG-9 to USG-13: holds every allocation against every applicable limit at `at`, or refuses. */
  async openOperationAt(
    tx: Tx,
    fin: FinanceLock,
    input: OpenInput,
    at: string,
  ): Promise<Opened> {
    fin.assertHolds(tx);
    const parsed = openInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const open = parsed.data;
    const deadline = new Date(open.deadline).toISOString();
    // USG-11: the answer the task key already has, if it was used.
    const replay = replayedOpening(
      await this.openings.findByTaskKey(tx, open.taskKey, deadline),
      open,
    );
    if (replay !== undefined) {
      return replay;
    }
    const admitted = await this.checkAdmission(tx, open, at);
    if ('status' in admitted) {
      return admitted;
    }
    const op = await this.openings.insertOperation(tx, open, {
      deadline,
      at,
      windows: windowsToJoin(admitted.counted, at),
    });
    return { status: 'opened', operationId: op.id };
  }

  async checkHeadroom(
    tx: Tx,
    fin: FinanceLock,
    input: HeadroomInput,
  ): Promise<{ readonly status: 'ok' } | Refusal> {
    fin.assertHolds(tx);
    return this.checkHeadroomAt(tx, fin, input, await this.clock.readTime(tx));
  }

  /** USG-12: whether an operation with these allocations would be admitted at `at`. Writes nothing. */
  async checkHeadroomAt(
    tx: Tx,
    fin: FinanceLock,
    input: HeadroomInput,
    at: string,
  ): Promise<{ readonly status: 'ok' } | Refusal> {
    fin.assertHolds(tx);
    const parsed = headroomInput.safeParse(input);
    if (!parsed.success) {
      return denied('invalid_input');
    }
    const admitted = await this.checkAdmission(tx, parsed.data, at);
    return 'status' in admitted ? admitted : { status: 'ok' };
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
}
