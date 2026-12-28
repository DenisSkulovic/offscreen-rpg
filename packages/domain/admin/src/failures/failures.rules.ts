/*
 * What may be said about an unexpected failure: which step it happened in and a short
 * error code. Messages, SQL, bound values and account data never leave this package.
 */

/**
 * A SQLSTATE or system code such as `57014` or `ECONNREFUSED`, else `unknown`. Where db says
 * `NO_CONNECTION`, the code of its reason is the one, where the reason has one (AD-72).
 */
export function errorCode(error: unknown): string {
  let current = error;
  let found = 'unknown';
  // Drivers and Drizzle put the code on the error or on one of its causes.
  for (let depth = 0; depth < 3; depth += 1) {
    if (typeof current !== 'object' || current === null) {
      break;
    }
    const { code, cause } = current as { code?: unknown; cause?: unknown };
    if (typeof code === 'string' && /^\w{1,32}$/.test(code)) {
      found = code;
      if (code !== 'NO_CONNECTION') {
        break;
      }
    }
    current = cause;
  }
  return found;
}
