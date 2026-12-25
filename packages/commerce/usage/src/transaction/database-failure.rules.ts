import { refused } from './refusal.rules.js';
import type { CommitUnknown, Refusal } from './refusal.rules.js';

/** How far a finance transaction got before it failed. */
export interface TransactionProgress {
  readonly locked: boolean;
  readonly finished: boolean;
}

/** How deep in a `cause` chain the driver's error is looked for. */
const MAX_CAUSES = 4;

/**
 * What a failed finance transaction answers. A wait for Usage's lock over its limit is `busy`
 * (USG-48); another database failure before the body finished, including a lock timeout inside the
 * body, is `transaction_failed` (USG-257); any failure after it finished is `commit_unknown`
 * (USG-256). Undefined: not a database failure, so a defect that propagates (USG-260).
 */
export function decideFailure(
  error: unknown,
  { locked, finished }: TransactionProgress,
): Refusal | CommitUnknown | undefined {
  if (finished) {
    return { kind: 'commit_unknown' };
  }
  const code = findDatabaseCode(error);
  if (code === '55P03' && !locked) {
    return refused('busy');
  }
  return code === undefined ? undefined : refused('transaction_failed');
}

/**
 * The SQLSTATE of a database failure: a five-character `code` on an error that also has the
 * driver's `severity`, on the error or its `cause` chain (USG-258). The driver's class is not
 * tested, because duplicate copies of the driver would defeat `instanceof` (USG-259).
 */
function findDatabaseCode(error: unknown): string | undefined {
  for (let layer = error, depth = 0; depth < MAX_CAUSES; depth += 1) {
    if (typeof layer !== 'object' || layer === null) {
      return undefined;
    }
    const { code, severity, cause } = layer as {
      readonly code?: unknown;
      readonly severity?: unknown;
      readonly cause?: unknown;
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
}
