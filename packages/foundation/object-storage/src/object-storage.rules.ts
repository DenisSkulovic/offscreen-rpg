import { ObjectStorageError } from './object-storage.errors.js';
import { maximumObjectBytes } from './object-storage.types.js';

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

/** The Content-Length a response declares, refused when invalid or over the read limit. */
export function declaredLength(
  declared: unknown,
  maxBytes: number,
): number | undefined {
  if (declared === undefined) {
    return undefined;
  }
  if (
    typeof declared !== 'number' ||
    !Number.isSafeInteger(declared) ||
    declared < 0
  ) {
    throw new ObjectStorageError('unavailable', {
      cause: new Error('invalid-content-length'),
    });
  }
  if (declared > maxBytes) {
    throw new ObjectStorageError('too-large');
  }
  return declared;
}

/** A response body that cannot be read as the object, with the reason as its cause. */
export function toUnavailableError(reason: string): ObjectStorageError {
  return new ObjectStorageError('unavailable', { cause: new Error(reason) });
}
