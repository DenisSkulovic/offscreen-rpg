/** PostgreSQL `query_canceled`, raised by `statement_timeout`. */
export const QUERY_CANCELED = '57014';

/** One field of a thrown value of unknown shape; `undefined` when it is not an object. */
export function errorField(error: unknown, key: string): unknown {
  return typeof error === 'object' && error !== null
    ? Reflect.get(error, key)
    : undefined;
}

/** Whether the error, or a cause of it, is a canceled statement. */
export function isStatementTimeout(error: unknown): boolean {
  for (let e = error, depth = 0; e && depth < 5; depth++) {
    if (errorField(e, 'code') === QUERY_CANCELED) {
      return true;
    }
    e = errorField(e, 'cause');
  }
  return false;
}
