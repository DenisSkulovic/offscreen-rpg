import type { Tx } from '@offscreen/db';
import { checkImageSize } from '@offscreen/images';
import {
  ObjectStorageError,
  type ObjectStorage,
} from '@offscreen/object-storage';
import { createHash, randomUUID } from 'node:crypto';
import {
  IMAGE_JOB_DEADLINE_MS,
  imageJobAllocation,
  imageJobQuote,
  toImageObjectKey,
} from './image-job-policy.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type { ImageGenerators, JobImage, JobSize } from './image-job.types.js';

export interface NewImageJob {
  readonly operationId: string;
  /** Names the consumer, so that each lists only its own jobs (IMJ-64). */
  readonly consumer: string;
  readonly subject: string;
  readonly route: string;
  readonly now: Date;
  /** The size of the image, the one named with the quote (IMJ-97). */
  readonly size?: JobSize;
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

  /**
   * IMJ-4, IMJ-97: what a job of the route and size costs and allocates; nothing without its
   * generator. A size that no generator makes throws (IMJ-99).
   */
  quote(route: string, size?: JobSize) {
    if (size !== undefined) {
      checkImageSize(size);
    }
    const generator = Object.hasOwn(this.generators, route)
      ? this.generators[route]
      : undefined;
    if (generator === undefined) {
      return undefined;
    }
    return {
      quoteMicrousd: imageJobQuote(generator, size),
      allocation: imageJobAllocation(generator, size),
    };
  }

  /**
   * IMJ-1: records one job in the consumer's transaction, after its Usage operation is open. The
   * route names the generator and is fixed from here on. Returns the job's id.
   */
  async open(tx: Tx, { now, size, ...job }: NewImageJob): Promise<string> {
    if (size !== undefined) {
      checkImageSize(size);
    }
    const id = randomUUID();
    await this.jobs.insert(tx, {
      id,
      ...job,
      ...(size && {
        requestedWidth: size.width,
        requestedHeight: size.height,
      }),
      deadline: new Date(now.getTime() + IMAGE_JOB_DEADLINE_MS).toISOString(),
    });
    return id;
  }

  /** IMJ-64: the consumer's jobs not yet ended, oldest first, up to `limit`. */
  listPending(
    consumer: string,
    limit: number,
  ): Promise<{ jobId: string; subject: string }[]> {
    return this.jobs.listPending(consumer, limit);
  }

  /**
   * IMJ-65 to IMJ-67: the consumer's pending jobs are started again, oldest first up to `rows`.
   * A start that fails holds back no other; together they fail the pass.
   */
  async startPending(
    consumer: string,
    pass: { readonly rows: number; readonly signal: AbortSignal },
    start: (job: {
      readonly jobId: string;
      readonly subject: string;
    }) => Promise<void>,
  ): Promise<void> {
    const pending = await this.listPending(consumer, pass.rows);
    const errors: unknown[] = [];
    for (const job of pending) {
      if (pass.signal.aborted) {
        break;
      }
      try {
        await start(job);
      } catch (error) {
        errors.push(error);
      }
    }
    if (errors.length > 0) {
      throw new AggregateError(errors, 'some image jobs could not be started');
    }
  }

  /** IMJ-57: queues the listed jobs that reached the provider, in the consumer's own transaction. */
  async queueDisposals(tx: Tx, jobIds: readonly string[]): Promise<void> {
    if (jobIds.length === 0) {
      return;
    }
    for (const { id } of await this.jobs.findReached(tx, jobIds)) {
      await this.jobs.queueDisposal(tx, id);
    }
  }

  /**
   * IMJ-52, IMJ-53: the delivered image of a job, or `not_found` when the job has none, the object is
   * absent or its bytes differ from the recorded ones; `unavailable` when it may still be there (IMJ-56).
   */
  async read(jobId: string): Promise<JobImage | 'not_found' | 'unavailable'> {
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
    const bytes = await this.fetch(this.storage, job.id, job.byteSize);
    if (typeof bytes === 'string') {
      return bytes;
    }
    if (createHash('sha256').update(bytes).digest('hex') !== job.imageSha256) {
      console.error(
        `image job: the image of ${job.id} does not match its digest`,
      );
      return 'not_found';
    }
    return { bytes, contentType: job.contentType };
  }

  /** The stored bytes, or whether they are gone or only out of reach. */
  private async fetch(
    storage: ObjectStorage,
    jobId: string,
    byteSize: number,
  ): Promise<Uint8Array | 'not_found' | 'unavailable'> {
    try {
      return await storage.get(toImageObjectKey(jobId), byteSize);
    } catch (error) {
      console.error(`image job: the image of ${jobId} could not be read`);
      const isGone =
        error instanceof ObjectStorageError &&
        (error.code === 'missing' || error.code === 'too-large');
      return isGone ? 'not_found' : 'unavailable';
    }
  }
}
