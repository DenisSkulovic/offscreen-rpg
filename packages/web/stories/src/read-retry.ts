import { isTransientFailure } from '@offscreen/web-http';

/** At most one retry of a safe GET, for a transport failure or a valid server error. */
export function retryTransientOnce(
  failureCount: number,
  error: Error,
): boolean {
  return failureCount < 1 && isTransientFailure(error);
}
