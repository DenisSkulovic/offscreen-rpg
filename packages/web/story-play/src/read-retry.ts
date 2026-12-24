import { isTransientFailure } from '@offscreen/web-http';

/** At most one retry of a safe GET, for a transport failure or a valid server error. */
export function retryTransient(failures: number, error: Error): boolean {
  return failures < 1 && isTransientFailure(error);
}
