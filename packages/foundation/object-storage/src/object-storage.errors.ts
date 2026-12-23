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
