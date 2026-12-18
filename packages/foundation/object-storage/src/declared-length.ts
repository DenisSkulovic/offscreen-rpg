import { ObjectStorageError } from './object-storage.js';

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
