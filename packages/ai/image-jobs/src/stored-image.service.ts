import { createHash } from 'node:crypto';
import {
  maximumObjectBytes,
  type ObjectStorage,
} from '@offscreen/object-storage';
import type { ImageJobFailure } from './db/image-job-failure.types.js';
import { assertSupplied } from './image-job-composition.rules.js';
import { toImageObjectKey } from './image-job-policy.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type {
  AcquireImage,
  ImageGenerators,
  ImageJobDisposalRow,
  StoredImage,
  Unanswered,
} from './image-job.types.js';

/** The stored images of jobs: stored once, and deleted with the providers' copies. */
export class StoredImageService {
  constructor(
    private readonly jobs: ImageJobRepository,
    private readonly generators: ImageGenerators,
    private readonly storage: ObjectStorage,
  ) {
    assertSupplied(storage, 'object storage');
  }

  /** The image's bytes are stored once; an object already there must be the same bytes (IMJ-43). */
  async store(
    jobId: string,
    acquire: AcquireImage,
    signal: AbortSignal,
  ): Promise<StoredImage | ImageJobFailure | Unanswered> {
    const acquired = await acquire();
    // As for the result read (IMJ-40).
    signal.throwIfAborted();
    if (acquired.kind === 'unavailable' && acquired.lasting !== true) {
      return 'unanswered';
    }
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
    // A job stored after its disposal was queued: the next drain deletes what it stored (IMJ-62).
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
   * IMJ-59, IMJ-102: the disposals longest waiting first, `rows` at a time, until none waits that
   * this pass has not attempted, for at most `budgetMs`. Each attempt is recorded before it starts,
   * and an entry is removed only while that record is still its last attempt (IMJ-63). Only the id
   * and a fixed label are logged.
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
    // One that is not finished waits again behind the others, so a later read finds it again.
    const attempted = new Set<string>();
    let waiting: readonly ImageJobDisposalRow[];
    do {
      const listed = await this.jobs.listWaitingDisposals(limits.rows);
      waiting = listed.filter(({ id }) => !attempted.has(id));
      for (const row of waiting) {
        if (until.aborted || Date.now() >= end) {
          return;
        }
        attempted.add(row.id);
        await this.attemptDisposal(row, until);
      }
    } while (waiting.length > 0);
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
    // Only a job with a number is queued; one without stays, to be seen.
    if (row.requestId === null) {
      return 'no_request_id';
    }
    try {
      const { kind } = await generator.dispose(row.requestId, { signal });
      return kind === 'disposed' || kind === 'not_found' ? 'done' : kind;
    } catch {
      return 'provider_error';
    }
  }
}
