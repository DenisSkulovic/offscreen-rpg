/** Accepts an `ObjectStorageError` of the given code, also one thrown by the built package. */
export const code = (expected: string) => (error: unknown) =>
  error instanceof Error &&
  error.name === 'ObjectStorageError' &&
  'code' in error &&
  error.code === expected;
