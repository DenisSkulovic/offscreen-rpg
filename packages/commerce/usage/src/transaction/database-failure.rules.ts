import { readDatabaseFailure } from '@offscreen/db';
import { LockWaitOver } from './lock-wait.errors.js';
import { refused } from './refusal.rules.js';
import type { CommitUnknown, Refusal } from './refusal.rules.js';

/**
 * What a failed finance transaction answers. `finished`: its commit was begun, and any failure is
 * `commit_unknown` (USG-256). Before that, a wait for one of Usage's locks over its limit is `busy`
 * and names the lock (USG-313), and another database failure, a lock timeout of the caller's included, is
 * `transaction_failed` and carries the failure (USG-257). Undefined: not a database failure, so a
 * defect that propagates (USG-260).
 */
export function decideFailure(
  error: unknown,
  finished: boolean,
): Refusal | CommitUnknown | undefined {
  if (finished) {
    return { kind: 'commit_unknown' };
  }
  if (error instanceof LockWaitOver) {
    return { ...refused('busy'), lock: error.lock };
  }
  const failure = readDatabaseFailure(error);
  // A database failure is one that the server answered with a code (USG-258).
  return failure?.sqlstate === undefined
    ? undefined
    : { ...refused('transaction_failed'), failure };
}
