import { readDatabaseFailure } from '@offscreen/db';
import type { Failure } from './failure.types.js';

/** A failure by what the database says of it; any other error has only failed (AE-12). */
export function describeFailure(error: unknown): Failure {
  const database = readDatabaseFailure(error);
  if (database === undefined) {
    return { failure: 'failed' };
  }
  const { kind, sqlstate } = database;
  return sqlstate === undefined
    ? { failure: kind }
    : { failure: kind, sqlstate };
}
