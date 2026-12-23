import type { Db } from '@offscreen/db';
import type { ChargeEvidence, ImageGenerator } from '@offscreen/images';
import type { AttemptView, UsageServices } from '@offscreen/usage/composition';
import type { AttemptSettlementService } from '../settling/attempt-settlement.service.js';
import {
  imageJobAllocation,
  toJobAttemptKey,
  toJobExecution,
} from './image-job-policy.rules.js';
import type {
  AttemptEnding,
  ImageJobRow,
  JobScope,
} from './image-job.types.js';

/** What a job asks of Usage: its attempt's reservation, authorization and end, and its operation's close. */
export class JobFundingService {
  constructor(
    private readonly db: Db,
    private readonly usage: Pick<
      UsageServices,
      'reads' | 'operations' | 'attempts' | 'clearance'
    >,
    private readonly settlement: AttemptSettlementService,
  ) {}

  /** The job's one Usage attempt, once it is reserved. */
  async findAttempt(row: ImageJobRow): Promise<AttemptView | undefined> {
    const operation = await this.usage.reads.readOperation(this.db, {
      operationId: row.operationId,
    });
    return operation?.attempts.find(
      (attempt) => attempt.attemptKey === toJobAttemptKey(row.id),
    );
  }

  async bind({ tx, fin }: JobScope, row: ImageJobRow): Promise<void> {
    const bound = await this.usage.operations.bindExecution(tx, fin, {
      operationId: row.operationId,
      execution: toJobExecution(row.id),
    });
    if (bound.status !== 'bound') {
      throw new Error(`the operation was not bound: ${bound.status}`);
    }
  }

  /** Reserves the quote under the job's own execution; false when Usage refuses. */
  async reserve(
    { tx, fin }: JobScope,
    row: ImageJobRow,
    generator: ImageGenerator,
  ): Promise<boolean> {
    const { maxMicrousd, ...allocation } = imageJobAllocation(generator);
    const reserved = await this.usage.attempts.reserveAttempt(tx, fin, {
      operationId: row.operationId,
      execution: toJobExecution(row.id),
      attemptKey: toJobAttemptKey(row.id),
      ...allocation,
      amountMicrousd: maxMicrousd,
    });
    return reserved.status === 'reserved' || reserved.status === 'existing';
  }

  async authorize(
    { tx, fin }: JobScope,
    row: ImageJobRow,
    attempt: AttemptView,
  ): Promise<boolean> {
    const granted = await this.usage.attempts.authorizeAttempt(tx, fin, {
      attemptId: attempt.attemptId,
      execution: toJobExecution(row.id),
    });
    return granted.status === 'authorized';
  }

  /** Settles what the job cost; true only when Usage took it (MEX-40). */
  async settle(
    { tx, fin }: JobScope,
    attempt: AttemptView,
    charge: ChargeEvidence | undefined,
  ): Promise<boolean> {
    const settled = await this.settlement.settleImageJob(tx, fin, {
      ...attempt,
      charge,
    });
    return settled.status === 'settled';
  }

  /** Ends the attempt of a failing job: settles or releases it. */
  async endAttempt(
    scope: JobScope,
    row: ImageJobRow,
    { of, as, charge }: AttemptEnding,
  ): Promise<void> {
    if (as === 'settle') {
      if (!(await this.settle(scope, of, charge))) {
        // The job still ends (MEX-40).
        console.error(`image job: ${row.id} settlement was refused`);
      }
      return;
    }
    const released = await this.usage.attempts.releaseAttempt(
      scope.tx,
      scope.fin,
      {
        attemptId: of.attemptId,
        execution: toJobExecution(row.id),
        ...(as === 'not_sent' && { notSent: true }),
      },
    );
    if (released.status !== 'released') {
      throw new Error(`the release was refused: ${released.status}`);
    }
  }

  async isDeliverable(
    { tx, fin }: JobScope,
    row: ImageJobRow,
  ): Promise<boolean> {
    const ready = await this.usage.clearance.deliverability(tx, fin, {
      operationId: row.operationId,
    });
    return ready.status === 'clear';
  }

  async closeDelivered(scope: JobScope, row: ImageJobRow): Promise<void> {
    const closed = await this.close(scope, row, 'delivered');
    if (closed !== 'closed') {
      throw new Error(`the delivered close was refused: ${closed}`);
    }
  }

  async closeFailed(scope: JobScope, row: ImageJobRow): Promise<void> {
    const closed = await this.close(scope, row, 'failed');
    if (closed !== 'closed') {
      throw new Error(`the job's operation was not closed: ${closed}`);
    }
  }

  private async close(
    { tx, fin }: JobScope,
    row: ImageJobRow,
    outcome: 'delivered' | 'failed',
  ) {
    const closed = await this.usage.operations.closeOperation(tx, fin, {
      operationId: row.operationId,
      execution: toJobExecution(row.id),
      outcome,
    });
    return closed.status;
  }
}
