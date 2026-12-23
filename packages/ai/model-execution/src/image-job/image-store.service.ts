import { createHash } from 'node:crypto';
import {
  maximumObjectBytes,
  type ObjectStorage,
} from '@offscreen/object-storage';
import type { ImageJobDisposalRepository } from './disposal.repository.js';
import type { ImageJobFailure } from './failures.types.js';
import { assertSupplied } from './image-job-composition.rules.js';
import { toImageObjectKey } from './image-job-policy.rules.js';
import type { AcquireImage, StoredImage } from './image-job.types.js';

/** Stores the image of a job, once. */
export class ImageStoreService {
  constructor(
    private readonly storage: ObjectStorage,
    private readonly disposals: ImageJobDisposalRepository,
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
    await this.disposals.rearm(jobId);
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
}
