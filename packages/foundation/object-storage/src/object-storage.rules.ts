import { ObjectStorageError } from './object-storage.errors.js';
import { maximumObjectBytes } from './object-storage.types.js';

/** Amazon S3's safe characters for object key names. */
const segment = /^[A-Za-z0-9!_.*'()-]+$/;
/** Amazon S3 general purpose bucket naming: 3 to 63 lowercase letters, digits, `.` and `-`. */
const bucketName = /^[a-z0-9][a-z0-9.-]{1,61}[a-z0-9]$/;
const maximumStoredKeyBytes = 1024;

export function isObjectKey(key: string): boolean {
  return (
    key.length > 0 &&
    key.length <= 1024 &&
    key
      .split('/')
      .every((part) => part !== '.' && part !== '..' && segment.test(part))
  );
}

export function assertObjectKey(key: string): void {
  if (!isObjectKey(key)) {
    throw new ObjectStorageError('invalid-key');
  }
}

/** Refuses a bucket name or a key prefix that S3 storage cannot be made over. */
export function assertStorageNames(
  bucket: string,
  prefix: string | undefined,
): void {
  if (!bucketName.test(bucket)) {
    throw new TypeError('S3 object storage bucket name is invalid');
  }
  if (prefix !== undefined && !isObjectKey(prefix)) {
    throw new TypeError('S3 object storage prefix is invalid');
  }
}

/** The key the object is stored under: the caller's, behind the prefix when there is one. */
export function toStoredKey(key: string, prefix: string | undefined): string {
  assertObjectKey(key);
  const stored = prefix === undefined ? key : `${prefix}/${key}`;
  if (Buffer.byteLength(stored, 'utf8') > maximumStoredKeyBytes) {
    throw new ObjectStorageError('invalid-key');
  }
  return stored;
}

export function assertObject(bytes: Uint8Array, contentType: string): void {
  if (!(bytes instanceof Uint8Array)) {
    throw new TypeError('Object bytes must be a Uint8Array');
  }
  if (typeof contentType !== 'string' || contentType.trim() === '') {
    throw new TypeError('Object content type is required');
  }
  if (bytes.byteLength > maximumObjectBytes) {
    throw new ObjectStorageError('too-large');
  }
}

export function assertReadLimit(maxBytes: number): void {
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

export function assertNotAborted(signal: AbortSignal | undefined): void {
  if (signal?.aborted === true) {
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
