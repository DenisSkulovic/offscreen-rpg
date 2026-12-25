interface DriverError extends Error {
  readonly code: string;
  readonly severity: string;
}

/** A failure as the PostgreSQL driver reports it, with its SQLSTATE. */
export function makeDriverError(code: string): DriverError {
  return Object.assign(new Error('driver'), { code, severity: 'ERROR' });
}
