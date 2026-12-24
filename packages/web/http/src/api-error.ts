/** How a failed call is reported, which failures end the session scope and which allow another try. */

/**
 * A failed HTTP call: `status` is 0 when no response arrived. `problem` is the refusal's problem
 * document as the caller's schema validated it. The message never includes a body, token, cookie or URL.
 */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  declare readonly problem?: Readonly<Record<string, unknown>>;

  constructor(
    status: number,
    code: string,
    problem?: Readonly<Record<string, unknown>>,
  ) {
    super('HTTP request failed');
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    if (problem !== undefined) {
      this.problem = problem;
    }
  }
}

/**
 * Whether a failure ends the session scope: the session is gone (401) or it is no longer the one
 * the page was rendered for (409 `web_owner_changed`). Matches the `status` and `code` of whatever a
 * capability fetcher throws. `requestJson` itself does not interpret codes.
 */
export function isOwnerRefusal(error: unknown): boolean {
  if (typeof error !== 'object' || error === null) {
    return false;
  }
  const { status, code } = error as { status?: unknown; code?: unknown };
  return status === 401 || (status === 409 && code === 'web_owner_changed');
}

/**
 * Whether a failed call may succeed on another try: a lost connection or deadline, unless the
 * server had already refused (4xx), or a valid server error.
 */
export function isTransientFailure(error: unknown): boolean {
  if (!(error instanceof ApiError)) {
    return false;
  }
  const refused = error.status >= 400 && error.status < 500;
  const lost =
    (error.code === 'transport' || error.code === 'timeout') && !refused;
  const serverFailure = error.status >= 500 && error.code !== 'invalid_problem';
  return lost || serverFailure;
}

/** The one retry rule of a safe read: once, and only after a transient failure. Never for a command. */
export function retryTransientOnce(
  failureCount: number,
  error: unknown,
): boolean {
  return failureCount < 1 && isTransientFailure(error);
}
