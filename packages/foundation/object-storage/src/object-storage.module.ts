import { S3Client } from '@aws-sdk/client-s3';
import type { ObjectStorageConfig } from './object-storage-config.rules.js';
import type { OwnedObjectStorage } from './object-storage.types.js';
import { S3ObjectStorage } from './s3-object-storage.client.js';

/**
 * Object storage over a new SDK client. The client makes one attempt per call, so retrying stays
 * with the caller, which knows whether the work may be repeated.
 */
export function createObjectStorage(
  config: ObjectStorageConfig,
): OwnedObjectStorage {
  const client = new S3Client({
    region: config.region,
    forcePathStyle: config.forcePathStyle,
    maxAttempts: 1,
    ...(config.endpoint !== undefined && { endpoint: config.endpoint }),
  });
  return new S3ObjectStorage(client, config.bucket, config.prefix);
}
