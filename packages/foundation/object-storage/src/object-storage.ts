/**
 * Opaque, immutable byte objects under caller-chosen keys. Callers own what the bytes mean, how
 * keys are named and how long objects live. The input rules below are shared by every storage.
 */

/** Hard ceiling for one object, on write and on read (32 MiB). */
export const maximumObjectBytes = 32 * 1024 * 1024;

export type ObjectStorageErrorCode =
  'missing' | 'unavailable' | 'too-large' | 'invalid-key';

export class ObjectStorageError extends Error {
  constructor(
    readonly code: ObjectStorageErrorCode,
    options?: ErrorOptions,
  ) {
    super(code, options);
    this.name = 'ObjectStorageError';
  }
}

/** `written` means this call created the object; `already-exists` says neither who wrote it nor whether its bytes match. */
export type PutIfAbsentResult = 'written' | 'already-exists';

export interface ObjectStorage {
  /** Creates the object only when absent. Never overwrites. */
  putIfAbsent(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    signal?: AbortSignal,
  ): Promise<PutIfAbsentResult>;
  /** Reads the whole object; `maxBytes` is at most {@link maximumObjectBytes}. */
  get(key: string, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array>;
  /** Removes the object; a key with no object also succeeds. */
  delete(key: string, signal?: AbortSignal): Promise<void>;
}

/** Amazon S3's safe characters for object key names. */
const segment = /^[A-Za-z0-9!_.*'()-]+$/;

export function isObjectKey(key: string) {
  return (
    key.length > 0 &&
    key.length <= 1024 &&
    key
      .split('/')
      .every((part) => part !== '.' && part !== '..' && segment.test(part))
  );
}

export function assertObjectKey(key: string) {
  if (!isObjectKey(key)) {
    throw new ObjectStorageError('invalid-key');
  }
}

export function assertObject(bytes: Uint8Array, contentType: string) {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError('Object bytes must be a Uint8Array');
  }
  if (typeof contentType !== 'string' || !contentType.trim()) {
    throw new TypeError('Object content type is required');
  }
  if (bytes.byteLength > maximumObjectBytes) {
    throw new ObjectStorageError('too-large');
  }
}

export function assertReadLimit(maxBytes: number) {
  if (
    !Number.isInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > maximumObjectBytes
  ) {
    throw new RangeError(
      `Read limit must be an integer from 1 to ${String(maximumObjectBytes)}`,
    );
  }
}

export function assertNotAborted(signal: AbortSignal | undefined) {
  if (signal?.aborted) {
    throw new ObjectStorageError('unavailable', { cause: signal.reason });
  }
}
