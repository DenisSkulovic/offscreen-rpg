import type { AttemptView } from '@offscreen/usage/composition';
import type { ImageJobFailure } from './failures.types.js';
import { decideRefusal, END, SUBMIT } from './image-job-step.rules.js';
import type {
  ImageGenerators,
  ImageJobRow,
  ImageJobStep,
} from './image-job.types.js';
import type { JobEndingService } from './job-ending.service.js';
import type { JobFundingService } from './job-funding.service.js';
import type { JobTransactionService } from './job-transaction.service.js';

/** Authorizing a job: reserve, then authorize under the consumer's lock (MEX-33, MEX-34). */
export class ImageJobAuthorizationService {
  constructor(
    private readonly transactions: JobTransactionService,
    private readonly funding: JobFundingService,
    private readonly ending: JobEndingService,
    private readonly generators: ImageGenerators,
  ) {}

  /** Reserves, then authorizes; a refusal spends nothing. */
  async authorize(row: ImageJobRow): Promise<ImageJobStep> {
    if (row.state !== 'pending') {
      return END;
    }
    if (row.submission !== 'unsent') {
      return SUBMIT;
    }
    if (!(await this.reserve(row))) {
      return END;
    }
    const attempt = await this.funding.findAttempt(row);
    if (attempt?.state === 'authorized') {
      return SUBMIT;
    }
    if (attempt?.state !== 'reserved') {
      // Neither reserved nor authorized: not provable unsent, so the job costs its quote and fails.
      return this.ending.settleAndFail(row, 'no_attempt');
    }
    return (await this.authorizeReserved(row, attempt)) ? SUBMIT : END;
  }

  /** Reserves the quote; a refusal fails the job with nothing held. */
  private reserve(row: ImageJobRow): Promise<boolean> {
    return this.transactions.inJob(row, 'the reservation', async (scope) => {
      await this.funding.bind(scope, row);
      const generator = this.generators[row.route];
      if (generator === undefined) {
        await this.ending.failIn(scope, row, { failure: 'no_generator' });
        return false;
      }
      if (await this.funding.reserve(scope, row, generator)) {
        return true;
      }
      await this.ending.failIn(scope, row, { failure: 'not_reserved' });
      return false;
    });
  }

  /** MEX-34: the consumer's `admit` is checked in the finance transaction that authorizes. */
  private authorizeReserved(
    row: ImageJobRow,
    attempt: AttemptView,
  ): Promise<boolean> {
    return this.transactions.inJob(row, 'the authorization', async (scope) => {
      let refusal: ImageJobFailure | undefined = decideRefusal(
        await this.transactions.admit(scope, row),
      );
      if (refusal === undefined) {
        if (await this.funding.authorize(scope, row, attempt)) {
          return true;
        }
        refusal = 'not_authorized';
      }
      await this.ending.failIn(scope, row, {
        failure: refusal,
        attempt: { of: attempt, as: 'release' },
      });
      return false;
    });
  }
}
