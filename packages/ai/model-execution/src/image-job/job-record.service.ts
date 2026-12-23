import { randomUUID } from 'node:crypto';
import type { Tx } from '@offscreen/db';
import type { ImageJobDisposalRepository } from './disposal.repository.js';
import { IMAGE_JOB_DEADLINE_MS } from './image-job-policy.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';

export interface NewImageJob {
  readonly operationId: string;
  /** Names the consumer, so that each lists only its own jobs (MEX-50). */
  readonly consumer: string;
  readonly subject: string;
  readonly route: string;
  readonly now: Date;
}

/** What a consumer does with job records: opens them, lists the pending ones and disposes of them. */
export class ImageJobRecordService {
  constructor(
    private readonly jobs: ImageJobRepository,
    private readonly disposals: ImageJobDisposalRepository,
  ) {}

  /**
   * MEX-28: records one job in the consumer's transaction, after its Usage operation is open. The
   * route names the generator and is fixed from here on. Returns the job's id.
   */
  async open(tx: Tx, { now, ...job }: NewImageJob): Promise<string> {
    const id = randomUUID();
    await this.jobs.insert(tx, {
      id,
      ...job,
      deadline: new Date(now.getTime() + IMAGE_JOB_DEADLINE_MS).toISOString(),
    });
    return id;
  }

  /** MEX-50: the consumer's jobs not yet ended, oldest first, up to `limit`. */
  listPending(
    consumer: string,
    limit: number,
  ): Promise<{ jobId: string; subject: string }[]> {
    return this.jobs.listPending(consumer, limit);
  }

  /** MEX-47: queues the listed jobs that reached the provider, in the consumer's own transaction. */
  async queueDisposals(tx: Tx, jobIds: readonly string[]): Promise<void> {
    if (jobIds.length === 0) {
      return;
    }
    for (const { id, requestId, route } of await this.jobs.findReached(
      tx,
      jobIds,
    )) {
      if (requestId !== null) {
        await this.disposals.queue(tx, { id, requestId, route });
      }
    }
  }
}
