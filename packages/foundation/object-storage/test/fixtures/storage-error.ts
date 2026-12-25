/** What an `ObjectStorageError` of the code shows, also one thrown by the built package. */
export function storageError(code: string): {
  readonly name: string;
  readonly code: string;
} {
  return { name: 'ObjectStorageError', code };
}
