import { readDatabaseFailure } from '@offscreen/db';
import type { FinanceResult } from '@offscreen/usage/composition';

/** How long after the first failure the tries of a settlement go on (MEX-211). */
const REPEAT_LIMIT_MS = 60_000;
/** How long they go on when the deadline of the call leaves less (MEX-211). */
const LEAST_REPEAT_MS = 5_000;
const FIRST_WAIT_MS = 500;
const LONGEST_WAIT_MS = 5_000;

/**
 * Whether what a settlement's transaction threw may pass (MEX-109): a failure of the database that
 * is no refusal. Anything else is a defect, or comes back every time (MEX-210).
 */
export function isRepeatableError(error: unknown): boolean {
  const kind = readDatabaseFailure(error)?.kind;
  return kind !== undefined && kind !== 'refused';
}

/**
 * Whether a settlement that was not committed is tried again (MEX-109, MEX-110, MEX-210).
 * `thrown` is what its body threw, none when it failed outside the body.
 */
export function isRepeatableResult(
  result: FinanceResult<unknown>,
  thrown: unknown,
): boolean {
  if (result.kind === 'refused') {
    return (
      result.code === 'busy' ||
      (result.code === 'transaction_failed' &&
        readDatabaseFailure(thrown)?.kind !== 'refused')
    );
  }
  return result.kind === 'commit_unknown';
}

/** What made a try fail, as the line of a repeated or given up settlement names it (MEX-215). */
export const toFailureKind = (
  result: FinanceResult<unknown> | undefined,
  thrown: unknown,
): string | undefined =>
  readDatabaseFailure(thrown)?.kind ??
  (result?.kind === 'refused' ? result.code : result?.kind);

/** When the tries end, by the first failure and the deadline of the call (MEX-211). */
export const toRepeatEnd = (failedAt: number, deadline: number): number =>
  Math.min(
    failedAt + REPEAT_LIMIT_MS,
    Math.max(deadline, failedAt + LEAST_REPEAT_MS),
  );

/** The wait before the try after `waits` earlier waits; `random` is in [0, 1) (MEX-212). */
export const toRepeatWait = (waits: number, random: number): number =>
  Math.min(FIRST_WAIT_MS * 2 ** waits, LONGEST_WAIT_MS) * (1 - random / 2);
