import { ApiError } from '@offscreen/web-http';

/** A read the address can never satisfy: it is malformed (400) or names nothing this reader may see (404). */
export function isUnavailable(error: unknown): boolean {
  return (
    error instanceof ApiError && (error.status === 400 || error.status === 404)
  );
}
