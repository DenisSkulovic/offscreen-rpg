import { readDatabaseFailure } from '@offscreen/db';

/** One field of a thrown value of unknown shape; `undefined` when it is not an object. */
export function errorField(error: unknown, key: string): unknown {
  return typeof error === 'object' && error !== null
    ? Reflect.get(error, key)
    : undefined;
}

/** Whether the server canceled the statement, as `statement_timeout` does (DC-78). */
export function isStatementTimeout(error: unknown): boolean {
  return readDatabaseFailure(error)?.kind === 'canceled';
}
