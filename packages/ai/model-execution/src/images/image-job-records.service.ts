import type { Tx } from '@offscreen/db';
import type { ObjectStorage } from '@offscreen/object-storage';
import { createHash, randomUUID } from 'node:crypto';
import {
  IMAGE_JOB_DEADLINE_MS,
  imageJobAllocation,
  imageJobQuote,
  toImageObjectKey,
} from './image-job-policy.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type { ImageGenerators, JobImage } from './image-job.types.js';

export interface NewImageJob {
  readonly operationId: string;
  /** Names the consumer, so that each lists only its own jobs (MEX-50). */
  readonly consumer: string;
  readonly subject: string;
  readonly route: string;
  readonly now: Date;
}

/** What a consumer asks of its image jobs' records; it needs no consumer hooks and no money. */
export class ImageJobRecordsService {
  constructor(
    private readonly jobs: ImageJobRepository,
    /** By route key; a composition without them quotes nothing. */
    private readonly generators: ImageGenerators = {},
    /** A composition without it reads no image. */
    private readonly storage?: ObjectStorage,
  ) {}

  /** MEX-28: what a job of the route costs and allocates; nothing without its generator. */
  quote(route: string) {
    const generator = Object.hasOwn(this.generators, route)
      ? this.generators[route]
      : undefined;
    if (generator === undefined) {
      return undefined;
    }
    return {
      quoteMicrousd: imageJobQuote(generator),
      allocation: imageJobAllocation(generator),
    };
  }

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
        await this.jobs.queueDisposal(tx, { id, requestId, route });
      }
    }
  }

  /**
   * MEX-46: the delivered image of a job, or `not_found` when the job has none, the object is
   * absent or its digest differs from the recorded one.
   */
  async read(jobId: string): Promise<JobImage | 'not_found'> {
    if (this.storage === undefined) {
      return 'not_found';
    }
    const job = await this.jobs.find(jobId);
    if (
      job?.state !== 'delivered' ||
      job.contentType === null ||
      job.byteSize === null
    ) {
      return 'not_found';
    }
    let bytes: Uint8Array;
    try {
      bytes = await this.storage.get(toImageObjectKey(job.id), job.byteSize);
    } catch {
      console.error(`image job: the image of ${job.id} could not be read`);
      return 'not_found';
    }
    if (createHash('sha256').update(bytes).digest('hex') !== job.imageSha256) {
      console.error(
        `image job: the image of ${job.id} does not match its digest`,
      );
      return 'not_found';
    }
    return { bytes, contentType: job.contentType };
  }
}
