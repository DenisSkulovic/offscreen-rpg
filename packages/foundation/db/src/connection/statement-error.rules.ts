import { DatabaseError } from 'pg';

/** pg's own words for a query whose connection failed; they quote nothing. */
const DRIVER_MESSAGES = new Set([
  'Query read timeout',
  'Connection terminated',
  'Connection terminated unexpectedly',
  'Client has encountered a connection error and is not queryable',
  'Client was closed and is not queryable',
]);

/** The SQLSTATE of `RAISE`: the message is the one that the code that raised it wrote. */
export const RAISED = 'P0001';

/** A field of a thrown value of unknown shape, where it is a text. */
export function textOf(error: unknown, key: string): string | undefined {
  const value: unknown =
    typeof error === 'object' && error !== null
      ? Reflect.get(error, key)
      : undefined;
  return typeof value === 'string' ? value : undefined;
}

/**
 * What the error of a failed query keeps: of a refusal the server's code and severity and the
 * names of what refused it (DB-68), and no other word of the server or the driver (DB-67).
 * `keepRaised` keeps the message of a `RAISE`, for a run of migrations (DB-82).
 */
export function cleanStatementError(
  error: unknown,
  keepRaised: boolean,
): Error {
  const severity = textOf(error, 'severity');
  if (severity === undefined) {
    return cleanDriverError(error);
  }
  const code = textOf(error, 'code');
  const message =
    keepRaised && code === RAISED
      ? (textOf(error, 'message') ?? '')
      : `database error ${String(code)}`;
  return Object.assign(new DatabaseError(message, 0, 'error'), {
    code,
    severity,
    constraint: textOf(error, 'constraint'),
    table: textOf(error, 'table'),
    column: textOf(error, 'column'),
  });
}

/** A failure of the driver: its own fixed words, or ours, and its code (DB-67). */
function cleanDriverError(error: unknown): Error {
  const message = textOf(error, 'message') ?? '';
  const code = textOf(error, 'code');
  const known = DRIVER_MESSAGES.has(message)
    ? message
    : 'the statement could not be run';
  const clean = new Error(known);
  return code === undefined ? clean : Object.assign(clean, { code });
}
