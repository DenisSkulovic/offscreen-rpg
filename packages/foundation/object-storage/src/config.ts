import { S3Client } from '@aws-sdk/client-s3';
import type { ObjectStorage } from './object-storage.js';
import { S3ObjectStorage } from './s3-object-storage.js';

/** Where objects are stored. Credentials are not part of it: the SDK's default provider chain supplies them. */
export type ObjectStorageConfig = Readonly<{
  bucket: string;
  region: string;
  endpoint?: string;
  prefix?: string;
  forcePathStyle: boolean;
}>;

/** Reads the setting from the `OBJECT_STORAGE_*` variables; throws naming the setting, never its value. */
export function readObjectStorageConfig(
  env: Record<string, string | undefined>,
): ObjectStorageConfig {
  const bucket = required(env, 'OBJECT_STORAGE_BUCKET');
  const region = required(env, 'OBJECT_STORAGE_REGION');
  const endpoint = env.OBJECT_STORAGE_ENDPOINT;
  if (endpoint !== undefined && !isHttpUrl(endpoint)) {
    throw invalid('OBJECT_STORAGE_ENDPOINT');
  }
  const pathStyle = env.OBJECT_STORAGE_FORCE_PATH_STYLE ?? 'false';
  if (pathStyle !== 'true' && pathStyle !== 'false') {
    throw invalid('OBJECT_STORAGE_FORCE_PATH_STYLE');
  }
  const prefix = env.OBJECT_STORAGE_PREFIX;
  return {
    bucket,
    region,
    ...(endpoint !== undefined && { endpoint }),
    ...(prefix !== undefined && { prefix }),
    forcePathStyle: pathStyle === 'true',
  };
}

/** Object storage that owns its SDK client; the host calls `destroy()` when it stops. */
export type OwnedObjectStorage = ObjectStorage & { destroy(): void };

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
  const storage = new S3ObjectStorage({
    client,
    bucket: config.bucket,
    ...(config.prefix !== undefined && { prefix: config.prefix }),
  });
  return {
    putIfAbsent: (...args) => storage.putIfAbsent(...args),
    get: (...args) => storage.get(...args),
    delete: (...args) => storage.delete(...args),
    destroy: () => {
      client.destroy();
    },
  };
}

function required(env: Record<string, string | undefined>, name: string) {
  const value = env[name];
  if (!value) {
    throw invalid(name);
  }
  return value;
}

function isHttpUrl(value: string) {
  try {
    const { protocol } = new URL(value);
    return protocol === 'http:' || protocol === 'https:';
  } catch {
    return false;
  }
}

function invalid(name: string) {
  return new Error(`Object storage setting ${name} is missing or invalid`);
}
