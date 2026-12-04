/**
 * Physical object bytes only. Callers own canonical content, identity, hashing,
 * equality, and domain publication. This layer stores opaque keys and raw bytes.
 */

/** Hard ceiling for a single put or for one bounded get (32 MiB). */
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

/** `written` means this call created the object; `already-exists` means a final object was already present (not proof of matching bytes). */
export type PutIfAbsentResult = 'written' | 'already-exists';

export interface ObjectStorage {
  /** Creates the object only when absent. Never overwrites. */
  putIfAbsent(
    key: string,
    bytes: Uint8Array,
    contentType: string,
    signal?: AbortSignal,
  ): Promise<PutIfAbsentResult>;
  /** Caller supplies a read ceiling at or below {@link maximumObjectBytes}. */
  get(key: string, maxBytes: number, signal?: AbortSignal): Promise<Uint8Array>;
}

const segment = /^[\x21-\x7E]+$/;

/**
 * Reject empty, absolute, traversal, or non-ASCII path segments before any disk or network key is used.
 * Lexical validation does not confine filesystem symlinks under parent directories.
 */
export function assertObjectKey(key: string) {
  if (
    key.length === 0 ||
    key.length > 1024 ||
    key.includes('\\') ||
    key.startsWith('/')
  ) {
    throw new ObjectStorageError('invalid-key');
  }
  const parts = key.split('/');
  for (const part of parts) {
    if (
      part.length === 0 ||
      part === '.' ||
      part === '..' ||
      !segment.test(part)
    ) {
      throw new ObjectStorageError('invalid-key');
    }
  }
}

export function assertByteCeiling(maxBytes: number) {
  if (
    !Number.isInteger(maxBytes) ||
    maxBytes < 1 ||
    maxBytes > maximumObjectBytes
  ) {
    throw new ObjectStorageError('too-large');
  }
}
