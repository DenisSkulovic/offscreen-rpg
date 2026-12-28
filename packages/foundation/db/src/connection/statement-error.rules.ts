import { DatabaseError } from 'pg';

/** pg's own words for a query whose connection failed; they quote nothing. Each with its code. */
const DRIVER_MESSAGES = new Map([
  ['Query read timeout', 'NO_ANSWER'],
  ['Connection terminated', 'CONNECTION_LOST'],
  ['Connection terminated unexpectedly', 'CONNECTION_LOST'],
  [
    'Client has encountered a connection error and is not queryable',
    'CONNECTION_LOST',
  ],
  ['Client was closed and is not queryable', 'CONNECTION_LOST'],
]);

/** The fixed words of pg's pool for a connection it could not give; they quote nothing. */
const POOL_MESSAGES = new Set([
  'timeout exceeded when trying to connect',
  'Connection terminated due to connection timeout',
  'Cannot use a pool after calling end on the pool',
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

/**
 * The error of a connection that ended by itself, which is handed on as it is: what the server
 * said keeps its code, and any other gets `CONNECTION_LOST` (DB-71).
 */
export function markConnectionLost(error: unknown): void {
  if (error instanceof Error && textOf(error, 'severity') === undefined) {
    Object.assign(error, { code: 'CONNECTION_LOST' });
  }
}

/**
 * The error of a checkout that gave no connection, over its cleaned reason, which keeps the code
 * of the server or the system (DB-67, DB-71).
 */
export function toNoConnectionError(error: unknown): Error {
  const message = textOf(error, 'message') ?? '';
  const clean = new Error(
    POOL_MESSAGES.has(message) ? message : 'no database connection',
    { cause: cleanStatementError(error, false) },
  );
  return Object.assign(clean, { code: 'NO_CONNECTION' });
}

/** A failure of the driver: its own fixed words, or ours, and a code (DB-67, DB-71). */
function cleanDriverError(error: unknown): Error {
  const message = textOf(error, 'message') ?? '';
  const known = DRIVER_MESSAGES.get(message);
  const clean = new Error(
    known === undefined ? 'the statement could not be run' : message,
  );
  const code = known ?? textOf(error, 'code');
  return code === undefined ? clean : Object.assign(clean, { code });
}
