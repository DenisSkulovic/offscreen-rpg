import type { Db } from '@offscreen/db';
import type { ImageGenerator, PreparedImageJob } from '@offscreen/images';
import type { AttemptView } from '@offscreen/usage/composition';
import type { ImageJobDisposalRepository } from './disposal.repository.js';
import type { ImageJobFailure } from './failures.types.js';
import { decidePollMs } from './image-job-policy.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type { ImageJobRow, ImageJobStep } from './image-job.types.js';
import type { JobEndingService } from './job-ending.service.js';

export interface Sending {
  readonly generator: ImageGenerator;
  readonly wire: PreparedImageJob;
  readonly signal: AbortSignal;
}

/** Sends a job whose gate is committed, and records what the provider answered. */
export class ImageSendService {
  constructor(
    private readonly db: Db,
    private readonly jobs: ImageJobRepository,
    private readonly disposals: ImageJobDisposalRepository,
    private readonly ending: JobEndingService,
  ) {}

  /** What the provider answered decides the release, the settlement or the polling. */
  async send(
    row: ImageJobRow,
    attempt: AttemptView,
    { generator, wire, signal }: Sending,
  ): Promise<ImageJobStep> {
    const outcome = await generator.submit(wire, {
      permit: () => true,
      signal,
    });
    if (outcome.kind === 'not_sent') {
      return this.releaseUnsent(row, attempt, 'not_sent');
    }
    if (outcome.kind === 'unknown') {
      return this.ending.settleAndFail({
        ...row,
        requestId: outcome.requestId ?? null,
      });
    }
    await this.recordAccepted(row, outcome.requestId);
    return { next: 'poll', pollMs: decidePollMs(generator) };
  }

  /** The job is proven unsent: its attempt is released and the job fails (MEX-36). */
  releaseUnsent(
    row: ImageJobRow,
    attempt: AttemptView,
    failure: ImageJobFailure,
  ): Promise<ImageJobStep> {
    return this.ending.end(row, {
      failure,
      submission: 'not_sent',
      attempt: { of: attempt, as: 'not_sent' },
    });
  }

  /** The provider's request id is kept on the job as soon as it is known (MEX-35). */
  private async recordAccepted(
    row: ImageJobRow,
    requestId: string,
  ): Promise<void> {
    if (await this.jobs.markAccepted(row.id, requestId)) {
      return;
    }
    // The job ended while it was being sent: its request id is still recorded, and the provider's job
    // is queued for disposal, since nothing will ever read it.
    await this.db.transaction(async (tx) => {
      await this.jobs.recordLateRequestId(tx, row.id, requestId);
      await this.disposals.queue(tx, {
        id: row.id,
        requestId,
        route: row.route,
      });
    });
  }
}
