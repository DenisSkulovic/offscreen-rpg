import type { ImageJobDisposalRepository } from './disposal.repository.js';
import type { ImageJobFailure } from './failures.types.js';
import { END, toUnprovenEnding } from './image-job-step.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type {
  ImageJobRow,
  ImageJobStep,
  JobEnding,
  JobScope,
} from './image-job.types.js';
import type { JobFundingService } from './job-funding.service.js';
import type { JobTransactionService } from './job-transaction.service.js';

/**
 * How a job ends without an image: the attempt is settled or released first, then the job and its
 * operation close, then the consumer is told (MEX-43).
 */
export class JobEndingService {
  constructor(
    private readonly transactions: JobTransactionService,
    private readonly funding: JobFundingService,
    private readonly jobs: ImageJobRepository,
    private readonly disposals: ImageJobDisposalRepository,
  ) {}

  /**
   * The job fails and its operation closes as failed. A subject that is gone is finished with
   * nothing, and what the job stored is queued for disposal (MEX-43, MEX-47).
   */
  async failIn(
    scope: JobScope,
    row: ImageJobRow,
    ending: JobEnding,
  ): Promise<void> {
    if (ending.attempt !== undefined) {
      await this.funding.endAttempt(scope, row, ending.attempt);
    }
    if (!(await this.jobs.markFailed(scope.tx, row.id, ending))) {
      return;
    }
    await this.funding.closeFailed(scope, row);
    if ((await this.transactions.admit(scope, row)) === 'gone') {
      await this.queueKnown(scope, row, ending.requestId ?? row.requestId);
      return;
    }
    await this.transactions.tellEnd(scope, row, {
      kind: 'failed',
      reason: ending.failure,
    });
  }

  /** Ends the job in its own transaction. */
  async end(row: ImageJobRow, ending: JobEnding): Promise<ImageJobStep> {
    await this.transactions.inJob(row, 'the ending', (scope) =>
      this.failIn(scope, row, ending),
    );
    return END;
  }

  /** Ends a job not provably unsent: its attempt, when it has one, costs its quote (MEX-36). */
  async settleAndFail(
    row: ImageJobRow,
    failure: ImageJobFailure = 'submission_unknown',
  ): Promise<ImageJobStep> {
    const attempt = await this.funding.findAttempt(row);
    return this.end(row, {
      ...toUnprovenEnding(row, failure),
      ...(attempt && { attempt: { of: attempt, as: 'settle' } }),
    });
  }

  private async queueKnown(
    { tx }: JobScope,
    { id, route }: ImageJobRow,
    requestId: string | null,
  ): Promise<void> {
    if (requestId !== null) {
      await this.disposals.queue(tx, { id, requestId, route });
    }
  }
}
