import type { StoryReadingService } from '@offscreen/stories';
import type { CallTally } from '../attempt-end.types.js';
import type { FailureReason } from '../schemas/shapes.js';
import type { AttemptOperationService } from '../spending/attempt-operation.service.js';
import type { FundedTransaction } from '../spending/spending.service.js';
import type { AttemptReportService } from './attempt-report.service.js';
import type { AttemptRunRepository } from './attempt-run.repository.js';
import { canFail, decideFailureReason } from './fail-attempt.rules.js';

/** The attempt to fail; its execution is null when it never began. */
export interface FailingAttempt {
  readonly attemptId: string;
  readonly operationId: string;
  readonly executionRef: string | null;
}

/** The reason on record, or `other`: the attempt is sealed or ended elsewhere and was left as it is. */
export type FailedAttempt = { readonly reason: FailureReason } | 'other';

/** Records that an attempt failed and ends its spending (SP-46, SP-172). */
export class FailAttemptService {
  constructor(
    private readonly operations: AttemptOperationService,
    private readonly attempts: AttemptRunRepository,
    private readonly reports: AttemptReportService,
    private readonly stories: Pick<StoryReadingService, 'lockRoot'>,
  ) {}

  /** `tally` counts the tool calls of the run that ends here, for the report (SP-227). */
  async fail(
    attempt: FailingAttempt,
    reason: FailureReason,
    tally?: Readonly<CallTally>,
  ): Promise<FailedAttempt> {
    const failed = await this.operations.inTransaction(
      (funding) => this.failInTransaction(funding, attempt, reason),
      (status) => `the failure was not recorded: ${status}`,
    );
    if (failed !== 'other') {
      await this.reports.reportEnd(attempt.attemptId, {
        outcome: 'failed',
        reason: failed.reason,
        tally,
      });
    }
    return failed;
  }

  /** For a caller that ends the attempt as part of its own work; it reports the end after its commit. */
  async failInTransaction(
    funding: FundedTransaction,
    { attemptId, operationId, executionRef }: FailingAttempt,
    reason: FailureReason,
  ): Promise<FailedAttempt> {
    const { tx } = funding;
    const storyId = await this.attempts.findStoryId(tx, attemptId);
    if (storyId === undefined) {
      return 'other';
    }
    // The story before the attempt, as every settlement locks them.
    await this.stories.lockRoot(tx, storyId);
    const locked = await this.attempts.lock(tx, attemptId);
    if (locked === undefined || !canFail(locked)) {
      return 'other';
    }

    const recorded = decideFailureReason(locked, reason);
    if (locked.state !== 'failed') {
      await this.attempts.markFailed(tx, attemptId, recorded);
    }
    if (executionRef !== null) {
      const spending = { storyId, operationId, executionRef };
      await this.operations.settleOpenCalls(funding, spending);
    }
    const closed = await this.operations.close(funding, {
      operationId,
      execution: executionRef,
      outcome: 'failed',
    });
    if (closed !== 'closed') {
      throw new Error(`failed close refused: ${closed}`);
    }
    return { reason: recorded };
  }
}
