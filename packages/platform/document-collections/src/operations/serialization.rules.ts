/** PostgreSQL `serialization_failure`. Drizzle wraps the driver error as `cause`. */
export function isSerializationFailure(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const { cause } = error as { cause?: unknown };
  const source = (cause ?? error) as { code?: unknown } | null;
  return source?.code === '40001';
}
