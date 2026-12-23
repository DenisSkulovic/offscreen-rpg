import type { ImageGenerator } from '@offscreen/images';
import type { AttemptView } from '@offscreen/usage/composition';
import type { ImageDeliveryService } from './delivery.service.js';
import { IMAGE_JOB_SIZE } from './image-job-policy.rules.js';
import type {
  ImageJobEnd,
  ImageJobRow,
  JobFinding,
} from './image-job.types.js';
import type { JobEndingService } from './job-ending.service.js';
import type { JobFundingService } from './job-funding.service.js';
import type { JobTransactionService } from './job-transaction.service.js';

/** The end of a job: settle its cost, then deliver the image or fail the job (MEX-40 to MEX-44). */
export class ImageJobCompletionService {
  constructor(
    private readonly transactions: JobTransactionService,
    private readonly funding: JobFundingService,
    private readonly ending: JobEndingService,
    private readonly delivery: ImageDeliveryService,
  ) {}

  async complete(
    row: ImageJobRow,
    generator: ImageGenerator | undefined,
    end: ImageJobEnd,
    signal: AbortSignal,
  ): Promise<void> {
    const attempt = await this.funding.findAttempt(row);
    const found = await this.findOutcome(row, generator, end, signal);
    if ('failure' in found || attempt === undefined) {
      await this.failUndeliverable(row, attempt, found);
      return;
    }
    const failure = (await this.settle(row, attempt, found))
      ? await this.delivery.storeAndDeliver(row, found.acquire, signal)
      : 'not_settled';
    // Anything but a delivered image closes the operation as failed; a settled cost stays settled.
    if (failure !== undefined) {
      await this.ending.end(row, { failure });
    }
  }

  private async failUndeliverable(
    row: ImageJobRow,
    attempt: AttemptView | undefined,
    found: JobFinding,
  ): Promise<void> {
    await this.ending.end(row, {
      failure: 'failure' in found ? found.failure : 'no_attempt',
      ...(attempt && {
        attempt: { of: attempt, as: 'settle', charge: found.charge },
      }),
    });
  }

  private settle(
    row: ImageJobRow,
    attempt: AttemptView,
    { charge }: JobFinding,
  ): Promise<boolean> {
    return this.transactions.inJob(row, 'the settlement', (scope) =>
      this.funding.settle(scope, attempt, charge),
    );
  }

  /** What the end of the job means for its cost and its image (MEX-40, MEX-41). */
  private async findOutcome(
    { requestId }: ImageJobRow,
    generator: ImageGenerator | undefined,
    end: ImageJobEnd,
    signal: AbortSignal,
  ): Promise<JobFinding> {
    if (requestId === null) {
      return { failure: 'no_job' };
    }
    switch (end.kind) {
      case 'timeout':
        return { failure: 'deadline' };
      case 'lost':
        return { failure: 'job_lost' };
      case 'failed':
        return { charge: end.charge, failure: 'provider_failed' };
      case 'completed':
        return this.readResult(generator, requestId, signal);
    }
  }

  /** The provider's answer to a completed job. */
  private async readResult(
    generator: ImageGenerator | undefined,
    requestId: string,
    signal: AbortSignal,
  ): Promise<JobFinding> {
    if (generator === undefined) {
      return { failure: 'no_generator' };
    }
    const result = await generator.result(requestId, { signal });
    switch (result.kind) {
      case 'succeeded':
        return result.flagged
          ? { charge: result.charge, failure: 'image_flagged' }
          : {
              charge: result.charge,
              acquire: () =>
                generator.acquire(result.image, IMAGE_JOB_SIZE, { signal }),
            };
      case 'invalid':
        return { charge: result.charge, failure: 'image_invalid' };
      case 'expired':
        return { failure: 'result_expired' };
      case 'unavailable':
        return { failure: 'result_unavailable' };
    }
  }
}
