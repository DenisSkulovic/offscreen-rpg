import {
  canonicalDecimal,
  MAX_BIGINT,
  microusdCeil,
  parseDecimal,
} from '../money.js';
import { denied, type DenyReason, type Refusal } from '../transaction.js';
import type { Decided } from './operations.js';
import type { SettlingAttempt } from './settlement.js';

/*
 * How the provider's figure replaces an estimate, and when its record is read again (USG-74,
 * USG-75), decided from what was read. Nothing here reads or writes.
 */

export interface EstimatedAttempt extends Pick<
  SettlingAttempt,
  'state' | 'costUsd' | 'costBasis'
> {
  readonly costMicrousd: bigint | null;
}

export type CorrectionDecision =
  | { readonly kind: 'refused'; readonly reason: DenyReason }
  /** The cost was reported before and stays: the same one, or another. */
  | { readonly kind: 'existing' | 'conflict' }
  | {
      readonly kind: 'corrected';
      readonly costUsd: string;
      readonly costMicrousd: bigint;
      /** What the totals move by; negative when the estimate was too high. */
      readonly deltaMicrousd: bigint;
    };

/** USG-74: what the cost the provider reported does to the attempt. */
export function decideCorrection(
  attempt: EstimatedAttempt,
  reportedUsd: string,
): CorrectionDecision {
  if (
    attempt.state !== 'settled' ||
    attempt.costUsd === null ||
    attempt.costMicrousd === null
  ) {
    return { kind: 'refused', reason: 'not_settled' };
  }
  const reported = parseDecimal(reportedUsd);
  const costUsd = canonicalDecimal(reported);
  if (attempt.costBasis === 'reported') {
    const same = costUsd === canonicalDecimal(parseDecimal(attempt.costUsd));
    return { kind: same ? 'existing' : 'conflict' };
  }
  const costMicrousd = microusdCeil(reported);
  return costMicrousd > MAX_BIGINT
    ? { kind: 'refused', reason: 'invalid_input' }
    : {
        kind: 'corrected',
        costUsd,
        costMicrousd,
        deltaMicrousd: costMicrousd - attempt.costMicrousd,
      };
}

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
