import { TransactionRollbackError } from 'drizzle-orm';

/**
 * Where an operator transaction failed. `before-commit`: its work never
 * completed, so COMMIT was never sent. `rolled-back`: the server acknowledged
 * COMMIT as a rollback. `commit`: the outcome of COMMIT is not known.
 * `sqlstate` is the database error code when there is one; nothing else of the
 * error (message, query, parameters) is kept.
 */
export interface TransactionFailure {
  phase: 'before-commit' | 'rolled-back' | 'commit';
  sqlstate?: string;
}

/** The SQLSTATE of a database error, possibly wrapped by Drizzle, or undefined. */
export function sqlstateOf(error: unknown): string | undefined {
  let current = error;
  for (let depth = 0; depth < 3 && current instanceof Error; depth += 1) {
    const code: unknown = Reflect.get(current, 'code');
    if (typeof code === 'string' && /^[0-9A-Z]{5}$/.test(code)) {
      return code;
    }
    current = current.cause;
  }
  return undefined;
}

export const withSqlstate = <T extends object>(
  failure: T,
  error: unknown,
): T & { sqlstate?: string } => {
  const sqlstate = sqlstateOf(error);
  return sqlstate === undefined ? failure : { ...failure, sqlstate };
};

/**
 * Classifies an error thrown by `db.transaction`, given whether the callback
 * completed. Relies on the pinned Drizzle patch: COMMIT is sent only after the
 * callback returns, and an acknowledged rollback throws TransactionRollbackError.
 * `settled` means nothing was committed; otherwise the outcome is unknown.
 */
export function transactionFailure(
  error: unknown,
  completed: boolean,
): { settled: boolean; failure: TransactionFailure } {
  if (!completed) {
    return {
      settled: true,
      failure: withSqlstate({ phase: 'before-commit' as const }, error),
    };
  }
  if (error instanceof TransactionRollbackError) {
    return { settled: true, failure: { phase: 'rolled-back' } };
  }
  return {
    settled: false,
    failure: withSqlstate({ phase: 'commit' as const }, error),
  };
}
