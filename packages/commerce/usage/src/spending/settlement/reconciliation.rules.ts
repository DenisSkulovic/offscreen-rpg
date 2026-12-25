import { refused } from '../../transaction/refusal.rules.js';
import type { Refusal } from '../../transaction/refusal.rules.js';
import type { Decided } from '../operations/operation.rules.js';
import type { SettlingAttempt } from './settlement.rules.js';

export type Postponed =
  | { readonly kind: 'postponed'; readonly readAfter: string }
  /** No further read is due: the estimate stands. */
  | { readonly kind: 'ended' };

type ReconcilingAttempt = Pick<SettlingAttempt, 'state'> & {
  readonly endedAt: string | null;
  readonly reconcileAfter: string | null;
};

interface PostponementFacts {
  /** Epoch milliseconds. */
  readonly now: number;
  /** Whether the record found belongs to another model or host. */
  readonly otherIdentity: boolean;
}

/** How long after an attempt ended its record is still read (USG-75, USG-186). */
const READ_FOR_MS = 24 * 3_600_000;

/** When the attempt's record is read again, if it is (USG-75, USG-186 to USG-189). */
export function decidePostponement(
  attempt: ReconcilingAttempt,
  { now, otherIdentity }: PostponementFacts,
): Decided<Postponed | Refusal> {
  if (attempt.state !== 'settled' || attempt.endedAt === null) {
    return { answer: refused('not_settled'), write: false };
  }
  if (attempt.reconcileAfter === null) {
    return { answer: { kind: 'ended' }, write: false };
  }
  const endedAt = Date.parse(attempt.endedAt);
  const sinceMs = now - endedAt;
  if (otherIdentity || sinceMs >= READ_FOR_MS) {
    return { answer: { kind: 'ended' }, write: true };
  }
  // Ever rarer: at twice the time since the attempt ended, the last time at 24 hours.
  const next = endedAt + Math.min(2 * sinceMs, READ_FOR_MS);
  return {
    answer: { kind: 'postponed', readAfter: new Date(next).toISOString() },
    write: true,
  };
}
