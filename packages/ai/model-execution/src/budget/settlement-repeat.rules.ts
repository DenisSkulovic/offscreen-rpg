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

/** Whether a settlement that was not committed is tried again (MEX-109, MEX-110, MEX-210). */
export function isRepeatableResult(result: FinanceResult<unknown>): boolean {
  if (result.kind === 'refused') {
    return (
      result.code === 'busy' ||
      (result.code === 'transaction_failed' &&
        result.failure?.kind !== 'refused')
    );
  }
  return result.kind === 'commit_unknown';
}

/** What made a try fail, as the line of a repeated or given up settlement names it (MEX-215). */
export const toFailureKind = (result: FinanceResult<unknown>): string =>
  result.kind === 'refused'
    ? (result.failure?.kind ?? result.code)
    : result.kind;

/**
 * What a refused transaction names as the cause of its throw (MEX-20): the failure that Usage met, or
 * else the refusal itself, which says what it waited for (USG-313).
 */
export const toRefusalCause = (result: FinanceResult<unknown>): unknown =>
  result.kind === 'refused' ? (result.failure ?? result) : undefined;

/** When the tries end, by the first failure and the deadline of the call (MEX-211). */
export const toRepeatEnd = (failedAt: number, deadline: number): number =>
  Math.min(
    failedAt + REPEAT_LIMIT_MS,
    Math.max(deadline, failedAt + LEAST_REPEAT_MS),
  );

/** The wait before the try after `waits` earlier waits; `random` is in [0, 1) (MEX-212). */
export const toRepeatWait = (waits: number, random: number): number =>
  Math.min(FIRST_WAIT_MS * 2 ** waits, LONGEST_WAIT_MS) * (1 - random / 2);

/**
 * How the call was closed before this try, or nothing while its row still waits for the result.
 * An earlier try may have committed this very result with its answer lost (MEX-110): only the run
 * that sent the call accepts it, so an accepted row holds this result. Closed in any other way, a
 * text stored now would have no owner; a call that was stopped since stores none.
 */
export function toEarlierClose(
  state: string | undefined,
  stopped: boolean,
): { readonly kind: 'accepted' | 'changed' } | undefined {
  if (state === 'accepted') {
    return { kind: 'accepted' };
  }
  return stopped || state === 'authorized' ? undefined : { kind: 'changed' };
}
