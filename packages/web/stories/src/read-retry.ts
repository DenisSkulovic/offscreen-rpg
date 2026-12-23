import { ApiError } from '@offscreen/web-http';

/** At most one retry of a safe GET, for a transport failure or a valid server error. */
export function retryTransientOnce(
  failureCount: number,
  error: Error,
): boolean {
  return failureCount < 1 && isTransient(error);
}

function isTransient(error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return false;
  }
  // A lost connection or deadline, unless the server had already refused (4xx).
  const refused = error.status >= 400 && error.status < 500;
  const lost =
    (error.code === 'transport' || error.code === 'timeout') && !refused;
  const serverFailure = error.status >= 500 && error.code !== 'invalid_problem';
  return lost || serverFailure;
}
