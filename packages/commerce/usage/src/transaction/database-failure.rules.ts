import { readDatabaseFailure } from '@offscreen/db';
import { refused } from './refusal.rules.js';
import type { CommitUnknown, Refusal } from './refusal.rules.js';

/** How far a finance transaction got before it failed. */
export interface TransactionProgress {
  readonly locked: boolean;
  readonly finished: boolean;
}

/**
 * What a failed finance transaction answers. A wait for Usage's lock over its limit is `busy`
 * (USG-48); another database failure before the commit is begun, a lock timeout included, is
 * `transaction_failed` and carries the failure (USG-257); any failure after that is `commit_unknown`
 * (USG-256). Undefined: not a database failure, so a defect that propagates (USG-260).
 */
export function decideFailure(
  error: unknown,
  { locked, finished }: TransactionProgress,
): Refusal | CommitUnknown | undefined {
  if (finished) {
    return { kind: 'commit_unknown' };
  }
  const failure = readDatabaseFailure(error);
  if (failure?.kind === 'lock_timeout' && !locked) {
    return refused('busy');
  }
  // A database failure is one that the server answered with a code (USG-258).
  return failure?.sqlstate === undefined
    ? undefined
    : { ...refused('transaction_failed'), failure };
}
