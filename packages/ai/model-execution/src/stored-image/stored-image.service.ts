import { createHash } from 'node:crypto';
import {
  maximumObjectBytes,
  type ObjectStorage,
} from '@offscreen/object-storage';
import type { ImageJobFailure } from '../db/image-job-failure.types.js';
import { assertSupplied } from '../image-job/image-job-composition.rules.js';
import { toImageObjectKey } from '../image-job/image-job-policy.rules.js';
import type { ImageJobRepository } from '../image-job/image-job.repository.js';
import type {
  AcquireImage,
  ImageGenerators,
  ImageJobDisposalRow,
  JobImage,
  StoredImage,
} from '../image-job/image-job.types.js';

/** The stored images of jobs: stored once, read back, and deleted with the providers' copies. */
export class StoredImageService {
  constructor(
    private readonly jobs: ImageJobRepository,
    private readonly generators: ImageGenerators,
    private readonly storage: ObjectStorage,
  ) {
    assertSupplied(storage, 'object storage');
  }

  /** The image's bytes are stored once; an object already there must be the same bytes (MEX-42). */
  async store(
    jobId: string,
    acquire: AcquireImage,
    signal: AbortSignal,
  ): Promise<StoredImage | ImageJobFailure> {
    const acquired = await acquire();
    if (acquired.kind !== 'acquired') {
      return `image_${acquired.kind}`;
    }
    const objectKey = toImageObjectKey(jobId);
    const put = await this.storage.putIfAbsent(
      objectKey,
      acquired.bytes,
      acquired.contentType,
      signal,
    );
    // A job stored after its disposal was queued: the next drain deletes what it stored (MEX-49).
    await this.jobs.rearmDisposal(jobId);
    if (
      put === 'already-exists' &&
      createHash('sha256')
        .update(await this.storage.get(objectKey, maximumObjectBytes, signal))
        .digest('hex') !== acquired.sha256
    ) {
      return 'stored_image_differs';
    }
    return {
      contentType: acquired.contentType,
      width: acquired.width,
      height: acquired.height,
      byteSize: acquired.bytes.byteLength,
      imageSha256: acquired.sha256,
    };
  }

  /**
   * MEX-46: the delivered image of a job, or `not_found` when the job has none, the object is
   * absent or its digest differs from the recorded one.
   */
  async read(jobId: string): Promise<JobImage | 'not_found'> {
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

  /**
   * MEX-48: the disposals longest waiting first, up to `rows`, for at most `budgetMs`. Each attempt
   * is recorded before it starts, and an entry is removed only while that record is still its last
   * attempt (MEX-49). Only the id and a fixed label are logged.
   */
  async drain(
    limits: { readonly rows: number; readonly budgetMs: number },
    signal: AbortSignal,
  ): Promise<void> {
    const end = Date.now() + limits.budgetMs;
    const until = AbortSignal.any([
      signal,
      AbortSignal.timeout(limits.budgetMs),
    ]);
    for (const row of await this.jobs.listWaitingDisposals(limits.rows)) {
      if (until.aborted || Date.now() >= end) {
        return;
      }
      await this.attemptDisposal(row, until);
    }
  }

  private async attemptDisposal(
    row: ImageJobDisposalRow,
    signal: AbortSignal,
  ): Promise<void> {
    const attemptedAt = await this.jobs.recordDisposalAttempt(row.id);
    if (attemptedAt === undefined) {
      return;
    }
    const outcome = await this.dispose(row, signal);
    if (outcome === 'done') {
      await this.jobs.removeDisposal(row.id, attemptedAt);
    } else {
      console.error(
        `image job: disposal ${row.id} is not finished: ${outcome}`,
      );
    }
  }

  /** Why a disposal is not finished, as a fixed label; `done` when the image is deleted and the provider confirmed. */
  private async dispose(
    row: ImageJobDisposalRow,
    signal: AbortSignal,
  ): Promise<string> {
    try {
      await this.storage.delete(toImageObjectKey(row.id), signal);
    } catch {
      return 'storage_unavailable';
    }
    const generator = this.generators[row.route];
    if (generator === undefined) {
      return 'no_generator';
    }
    try {
      const { kind } = await generator.dispose(row.requestId, { signal });
      return kind === 'disposed' || kind === 'not_found' ? 'done' : kind;
    } catch {
      return 'provider_error';
    }
  }
}
