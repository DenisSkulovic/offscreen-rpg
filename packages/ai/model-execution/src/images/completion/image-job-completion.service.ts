import type { ImageGenerator } from '@offscreen/images';
import type { AttemptView } from '@offscreen/usage/composition';
import type { ImageJobFailure } from '../../db/image-job-failure.types.js';
import { IMAGE_JOB_SIZE } from '../image-job-policy.rules.js';
import { decideRefusal, END } from '../image-job-step.rules.js';
import type { ImageJobRepository } from '../image-job.repository.js';
import type { ImageJobService } from '../image-job.service.js';
import type {
  AcquireImage,
  ImageGenerators,
  ImageJobEnd,
  ImageJobRow,
  ImageJobStep,
  JobFinding,
  StoredImage,
} from '../image-job.types.js';
import type { StoredImageService } from '../storage/stored-image.service.js';

/** The end of a submitted job (MEX-30): asked to stop, or settled and then delivered or failed. */
export class ImageJobCompletionService {
  constructor(
    private readonly records: ImageJobService,
    private readonly jobs: ImageJobRepository,
    private readonly generators: ImageGenerators,
    private readonly images: StoredImageService,
  ) {}

  /** MEX-39: a job past its deadline is asked to stop; one attempt, whatever it answers. Then it finishes as timed out. */
  async cancel(jobId: string, signal: AbortSignal): Promise<ImageJobStep> {
    const row = await this.jobs.find(jobId);
    if (row?.state !== 'pending') {
      return END;
    }
    try {
      await this.requestStop(row, signal);
    } catch (error) {
      // One attempt: the job costs its quote whatever the provider answered (MEX-132, MEX-154).
      if (signal.aborted) {
        throw error;
      }
    }
    return { next: 'finish', end: { kind: 'timeout' } };
  }

  /** Settles the job, then stores and delivers the image or fails the job (MEX-40 to MEX-44). */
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
    const attempt = await this.records.findAttempt(row);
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
      await this.records.end(row, { failure });
    }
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
    // An answer the abort cut short is no failure of the job: the finish is run again (MEX-156).
    signal.throwIfAborted();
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

  private async failUndeliverable(
    row: ImageJobRow,
    attempt: AttemptView | undefined,
    found: JobFinding,
  ): Promise<void> {
    await this.records.end(row, {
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
    return this.records.inJob(row, 'the settlement', (scope) =>
      this.records.settle(scope, attempt, charge),
    );
  }

  /** The reason the image could not be stored and delivered, or none. */
  private async storeAndDeliver(
    row: ImageJobRow,
    acquire: AcquireImage,
    signal: AbortSignal,
  ): Promise<ImageJobFailure | undefined> {
    // A subject gone or stopped meanwhile stores nothing; the lock in `deliver` decides the rest.
    const refusal = await this.records.inJob(
      row,
      'the storage check',
      async (scope) => decideRefusal(await this.records.admit(scope, row)),
    );
    if (refusal !== undefined) {
      return refusal;
    }
    const stored = await this.images.store(row.id, acquire, signal);
    return typeof stored === 'string' ? stored : this.deliver(row, stored);
  }

  /** Delivers under the consumer's lock: it continues, delivery is clear in Usage, then delivered (MEX-43). */
  private deliver(
    row: ImageJobRow,
    stored: StoredImage,
  ): Promise<ImageJobFailure | undefined> {
    return this.records.inJob(row, 'the delivery', async (scope) => {
      const refusal = decideRefusal(await this.records.admit(scope, row));
      if (refusal !== undefined) {
        return refusal;
      }
      if (!(await this.records.isDeliverable(scope, row))) {
        return 'delivery_blocked';
      }
      if (!(await this.jobs.markDelivered(scope.tx, row.id, stored))) {
        return 'not_settled';
      }
      await this.records.closeDelivered(scope, row);
      await this.records.tellEnd(scope, row, { kind: 'delivered' });
      return undefined;
    });
  }
}
