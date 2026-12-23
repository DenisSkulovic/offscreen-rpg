import { createHash } from 'node:crypto';
import type { ObjectStorage } from '@offscreen/object-storage';
import { toImageObjectKey } from './image-job-policy.rules.js';
import type { ImageJobRepository } from './image-job.repository.js';
import type { JobImage } from './image-job.types.js';

/** Reads a delivered job's stored image. */
export class JobImageService {
  constructor(
    private readonly jobs: ImageJobRepository,
    private readonly storage: ObjectStorage,
  ) {}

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
}
