import { readDatabaseFailure } from '@offscreen/db';

/** Db's word for a failure (AN-84, AN-108): never a message, a statement or a value of one. */
export function toFailureCode(error: unknown): string {
  const failure = readDatabaseFailure(error);
  return failure?.sqlstate ?? failure?.code ?? failure?.kind ?? 'unknown';
}
