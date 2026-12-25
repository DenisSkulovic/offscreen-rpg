/** PostgreSQL `query_canceled`, raised by `statement_timeout`. */
export const QUERY_CANCELED = '57014';

/** How deep an error is searched; a chain of causes may be a circle. */
const MAX_CAUSES = 5;

/** One field of a thrown value of unknown shape; `undefined` when it is not an object. */
export function errorField(error: unknown, key: string): unknown {
  return typeof error === 'object' && error !== null
    ? Reflect.get(error, key)
    : undefined;
}

/** Whether the error, or a cause of it, is a canceled statement. */
export function isStatementTimeout(error: unknown): boolean {
  let current = error;
  for (let depth = 0; depth < MAX_CAUSES; depth += 1) {
    if (errorField(current, 'code') === QUERY_CANCELED) {
      return true;
    }
    current = errorField(current, 'cause');
  }
  return false;
}
