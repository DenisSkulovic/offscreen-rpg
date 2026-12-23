import type { ImageJobCompletionService } from './completion.service.js';
import { assertSupplied } from './image-job-composition.rules.js';
import { decidePollMs, readDeadlineMs } from './image-job-policy.rules.js';
import { decideNextStep, END, toJobStatus } from './image-job-step.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type {
  ImageGenerators,
  ImageJobEnd,
  ImageJobRow,
  ImageJobStatus,
  ImageJobStep,
} from './image-job.types.js';

/** The steps after the send (MEX-30): following a job, asking it to stop and finishing it. */
export class ImageJobTrackingService {
  constructor(
    private readonly jobs: ImageJobRepository,
    private readonly generators: ImageGenerators,
    private readonly clock: () => Date,
    private readonly completion: ImageJobCompletionService,
  ) {
    assertSupplied(generators, 'generator map');
  }

  /** One status read of the job: wait and read again, cancel it (its deadline passed) or finish it. */
  async status(jobId: string, signal: AbortSignal): Promise<ImageJobStep> {
    const row = await this.jobs.find(jobId);
    return decideNextStep(
      await this.readStatus(row, signal),
      decidePollMs(row && this.generators[row.route]),
    );
  }

  /** MEX-39: a job past its deadline is asked to stop; one attempt, whatever it answers. Then it finishes as timed out. */
  async cancel(jobId: string, signal: AbortSignal): Promise<ImageJobStep> {
    const row = await this.jobs.find(jobId);
    if (row?.state !== 'pending') {
      return END;
    }
    try {
      await this.requestStop(row, signal);
    } catch (error) {
      // One attempt: the job costs its quote whatever the provider answered (MEX-39).
      if (signal.aborted) {
        throw error;
      }
    }
    return { next: 'finish', end: { kind: 'timeout' } };
  }

  /** Settles the job, then stores and delivers the image or fails the job. */
  async finish(
    jobId: string,
    end: ImageJobEnd,
    signal: AbortSignal,
  ): Promise<void> {
    const row = await this.jobs.find(jobId);
    if (row?.state === 'pending') {
      await this.completion.complete(
        row,
        this.generators[row.route],
        end,
        signal,
      );
    }
  }

  /** A read that did not answer is waiting, bounded by the deadline (MEX-38). */
  private async readStatus(
    row: ImageJobRow | undefined,
    signal: AbortSignal,
  ): Promise<ImageJobStatus> {
    const generator =
      row?.state === 'pending' ? this.generators[row.route] : undefined;
    if (row?.requestId == null || generator === undefined) {
      return { kind: 'lost' };
    }
    if (this.clock().getTime() >= readDeadlineMs(row)) {
      return { kind: 'timeout' };
    }
    return toJobStatus(await generator.status(row.requestId, { signal }));
  }

  private async requestStop(
    row: ImageJobRow,
    signal: AbortSignal,
  ): Promise<void> {
    if (row.requestId !== null) {
      await this.generators[row.route]?.cancel(row.requestId, { signal });
    }
  }
}
