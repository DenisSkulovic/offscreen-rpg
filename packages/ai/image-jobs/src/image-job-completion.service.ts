import type { ImageGenerator } from '@offscreen/images';
import type { AttemptView } from '@offscreen/usage/composition';
import type { ImageJobFailure } from './db/image-job-failure.types.js';
import { toJobSize } from './image-job-policy.rules.js';
import { decideRefusal, END } from './image-job-step.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type { ImageJobTransactionService } from './image-job-transaction.service.js';
import type {
  AcquireImage,
  ImageGenerators,
  ImageJobEnd,
  ImageJobRow,
  ImageJobStep,
  JobFinding,
  StoredImage,
} from './image-job.types.js';
import type { StoredImageService } from './stored-image.service.js';

/** What reading a completed job's result needs. */
interface Reading {
  readonly generator: ImageGenerator | undefined;
  readonly requestId: string;
  readonly signal: AbortSignal;
}

/** The end of a submitted job (IMJ-5): asked to stop, or settled and then delivered or failed. */
export class ImageJobCompletionService {
  constructor(
    private readonly transactions: ImageJobTransactionService,
    private readonly jobs: ImageJobRepository,
    private readonly generators: ImageGenerators,
    private readonly images: StoredImageService,
  ) {}

  /** IMJ-30: a job past its deadline is asked to stop; one attempt, whatever it answers. Then it finishes as timed out. */
  async cancel(jobId: string, signal: AbortSignal): Promise<ImageJobStep> {
    const row = await this.jobs.find(jobId);
    if (row?.state !== 'pending') {
      return END;
    }
    try {
      await this.requestStop(row, signal);
    } catch (error) {
      // One attempt: the job costs its quote whatever the provider answered (IMJ-33, IMJ-31).
      if (signal.aborted) {
        throw error;
      }
    }
    return { next: 'finish', end: { kind: 'timeout' } };
  }

  /** Settles the job, then stores and delivers the image or fails the job (IMJ-32 to IMJ-49). */
  async finish(
    jobId: string,
    end: ImageJobEnd,
    signal: AbortSignal,
  ): Promise<void> {
    const row = await this.jobs.find(jobId);
    if (row?.state === 'pending') {
      await this.complete(row, this.generators[row.route], end, signal);
    }
  }

  private async requestStop(
    row: ImageJobRow,
    signal: AbortSignal,
  ): Promise<void> {
    if (row.requestId !== null) {
      await this.generators[row.route]?.cancel(row.requestId, { signal });
    }
  }

  private async complete(
    row: ImageJobRow,
    generator: ImageGenerator | undefined,
    end: ImageJobEnd,
    signal: AbortSignal,
  ): Promise<void> {
    const attempt = await this.transactions.findAttempt(row);
    const found = await this.findOutcome(row, generator, end, signal);
    if ('failure' in found || attempt === undefined) {
      await this.failUndeliverable(row, attempt, found);
      return;
    }
    const failure = (await this.settle(row, attempt, found))
      ? await this.storeAndDeliver(row, found.acquire, signal)
      : 'not_settled';
    // Anything but a delivered image closes the operation as failed; a settled cost stays settled.
    if (failure !== undefined) {
      await this.transactions.end(row, { failure });
    }
  }

  /** What the end of the job means for its cost and its image (IMJ-32, IMJ-38). */
  private async findOutcome(
    row: ImageJobRow,
    generator: ImageGenerator | undefined,
    end: ImageJobEnd,
    signal: AbortSignal,
  ): Promise<JobFinding> {
    const { requestId } = row;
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
        return this.readResult(row, { generator, requestId, signal });
    }
  }

  /** The provider's answer to a completed job. */
  private async readResult(
    row: ImageJobRow,
    { generator, requestId, signal }: Reading,
  ): Promise<JobFinding> {
    if (generator === undefined) {
      return { failure: 'no_generator' };
    }
    const result = await generator.result(requestId, { signal });
    // An answer the abort cut short is no failure of the job: the finish is run again (IMJ-40).
    signal.throwIfAborted();
    switch (result.kind) {
      case 'succeeded':
        return result.flagged
          ? { charge: result.charge, failure: 'image_flagged' }
          : {
              charge: result.charge,
              acquire: () =>
                generator.acquire(result.image, toJobSize(row), { signal }),
            };
      case 'invalid':
        return { charge: result.charge, failure: 'image_invalid' };
      case 'expired':
        return { failure: 'result_expired' };
      case 'unavailable':
        return { failure: 'result_unavailable' };
    }
  }

  private async failUndeliverable(
    row: ImageJobRow,
    attempt: AttemptView | undefined,
    found: JobFinding,
  ): Promise<void> {
    await this.transactions.end(row, {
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
      this.transactions.settle(scope, attempt, charge),
    );
  }

  /** The reason the image could not be stored and delivered, or none. */
  private async storeAndDeliver(
    row: ImageJobRow,
    acquire: AcquireImage,
    signal: AbortSignal,
  ): Promise<ImageJobFailure | undefined> {
    // A subject gone or stopped meanwhile stores nothing; the lock in `deliver` decides the rest.
    const refusal = await this.transactions.inJob(
      row,
      'the storage check',
      async (scope) => decideRefusal(await this.transactions.admit(scope, row)),
    );
    if (refusal !== undefined) {
      return refusal;
    }
    const stored = await this.images.store(row.id, acquire, signal);
    return typeof stored === 'string' ? stored : this.deliver(row, stored);
  }

  /** Delivers under the consumer's lock: it continues, delivery is clear in Usage, then delivered (IMJ-44). */
  private deliver(
    row: ImageJobRow,
    stored: StoredImage,
  ): Promise<ImageJobFailure | undefined> {
    return this.transactions.inJob(row, 'the delivery', async (scope) => {
      const refusal = decideRefusal(await this.transactions.admit(scope, row));
      if (refusal !== undefined) {
        return refusal;
      }
      if (!(await this.transactions.isDeliverable(scope, row))) {
        return 'delivery_blocked';
      }
      if (!(await this.jobs.markDelivered(scope.tx, row.id, stored))) {
        return 'not_settled';
      }
      await this.transactions.closeDelivered(scope, row);
      await this.transactions.tellEnd(scope, row, { kind: 'delivered' });
      return undefined;
    });
  }
}
