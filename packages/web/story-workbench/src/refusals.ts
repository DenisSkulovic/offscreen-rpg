import { ApiError } from '@offscreen/web-http';

/** The grant is gone or never existed: nothing read under it may stay on screen. */
export const isConcealed = (error: unknown): boolean =>
  error instanceof ApiError && error.status === 404;
