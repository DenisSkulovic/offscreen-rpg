import { inspect } from 'node:util';

import { DatabaseError } from 'pg';

/** What pg throws when the server refuses a statement, with `value` wherever PostgreSQL can quote one. */
export function serverRefusal(value: string, code = '23514'): DatabaseError {
  return Object.assign(
    new DatabaseError(`invalid input: "${value}"`, 1, 'error'),
    {
      code,
      severity: 'ERROR',
      constraint: 'story_text_check',
      table: 'story_text',
      column: 'body',
      detail: `Failing row contains (1, ${value}).`,
      hint: `Not ${value}`,
      where: `JSON data, line 1: ${value}...`,
    },
  );
}

/** Everything an error holds and wraps, as text: what could reach a log or a record. */
export function allOf(error: unknown): string {
  return inspect(error, { depth: 10, showHidden: true });
}
