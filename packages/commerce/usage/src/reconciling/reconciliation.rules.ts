import { denied, type Refusal } from '../finance/refusal.types.js';
import type { Decided } from '../operations/operation.rules.js';
import type { SettlingAttempt } from '../settling/settlement.rules.js';

/*
 * When the provider's record of an estimated attempt is read again (USG-75), decided from what was
 * read. Nothing here reads or writes.
 */

/** How long after an attempt ended its record is still read. */
const READ_FOR_MS = 24 * 3_600_000;

/**
 * USG-75: when the record of an attempt that ended at `endedAt` is next read, after a read at `now`
 * (both epoch milliseconds): at twice the time since it ended, the last time at 24 hours; null: never.
 */
export function nextReadAt(endedAt: number, now: number): number | null {
  const since = now - endedAt;
  return since >= READ_FOR_MS
    ? null
    : endedAt + Math.min(2 * since, READ_FOR_MS);
}

export type Postponed =
  | { readonly status: 'postponed'; readonly readAfter: string }
  /** No further read is due: the estimate stands. */
  | { readonly status: 'ended' };

/** USG-75: when the attempt's record is read again, if it is. */
export function decidePostponement(
  attempt: Pick<SettlingAttempt, 'state'> & {
    readonly endedAt: string | null;
    readonly reconcileAfter: string | null;
  },
  facts: {
    /** Epoch milliseconds. */
    readonly now: number;
    readonly otherIdentity: boolean;
  },
): Decided<Postponed | Refusal> {
  if (attempt.state !== 'settled' || attempt.endedAt === null) {
    return { answer: denied('not_settled'), write: false };
  }
  if (attempt.reconcileAfter === null) {
    return { answer: { status: 'ended' }, write: false };
  }
  const next = facts.otherIdentity
    ? null
    : nextReadAt(Date.parse(attempt.endedAt), facts.now);
  return {
    answer:
      next === null
        ? { status: 'ended' }
        : { status: 'postponed', readAfter: new Date(next).toISOString() },
    write: true,
  };
}
