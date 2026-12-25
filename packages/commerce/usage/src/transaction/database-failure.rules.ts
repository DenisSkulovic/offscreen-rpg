import { refused, type CommitUnknown, type Refusal } from './refusal.rules.js';

/**
 * The SQLSTATE of a database failure: a five-character `code` on an error that also has
 * the driver's `severity`, on the error or its `cause` chain. The driver's class is not
 * tested, because duplicate copies of the driver would defeat `instanceof`.
 */
const databaseCode = (error: unknown): string | undefined => {
  for (let layer = error, depth = 0; depth < 4; depth += 1) {
    if (typeof layer !== 'object' || layer === null) {
      return undefined;
    }
    const { code, severity, cause } = layer as {
      code?: unknown;
      severity?: unknown;
      cause?: unknown;
    };
    if (
      typeof code === 'string' &&
      code.length === 5 &&
      typeof severity === 'string'
    ) {
      return code;
    }
    layer = cause;
  }
  return undefined;
};

/** How far a finance transaction got before it failed. */
export interface TransactionProgress {
  readonly locked: boolean;
  readonly finished: boolean;
}

/**
 * USG-44: what a failed finance transaction answers. A lock wait over its limit is `busy`;
 * another database failure before the body finished, including a lock timeout inside the body,
 * is `transaction_failed`; any failure after it finished is `commit_unknown`. Undefined: not a
 * database failure, so a defect that propagates.
 */
export function decideFailure(
  error: unknown,
  { locked, finished }: TransactionProgress,
): Refusal | CommitUnknown | undefined {
  if (finished) {
    return { kind: 'commit_unknown' };
  }
  const code = databaseCode(error);
  if (code === '55P03' && !locked) {
    return refused('busy');
  }
  return code === undefined ? undefined : refused('transaction_failed');
}
