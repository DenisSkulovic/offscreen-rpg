import type { ProcessResult } from '../events/event.types.js';

/** What a sweep has done until now (BIL-117). */
export interface SweepReport {
  /** Messages Stripe listed as not delivered, and how many of them were new. */
  readonly listed: number;
  readonly stored: number;
  readonly listing: Progress | 'failed';
  /** Stored events that were unprocessed, and how many of them were taken. */
  readonly due: number;
  readonly taken: number;
  /** How many failed with each code. */
  readonly failures: Readonly<Record<string, number>>;
  readonly sweep: Progress;
  /** The orders to end a membership that were carried out, and what is left of them (BIL-228). */
  readonly orders: OrderCount;
}

interface OrderCount {
  readonly taken: number;
  readonly unfinished: number;
  readonly failures: Readonly<Record<string, number>>;
}

type Progress = 'running' | 'complete' | 'cut_off';

/** A sweep starts no further order after this, which leaves the messages their time (BIL-225). */
export const ORDER_TIME_MS = 60_000;
/** The most orders one sweep takes (BIL-230). */
export const MAX_ORDERS = 1000;
/** A sweep asks for no further page after this (BIL-162). */
export const LISTING_TIME_MS = 2 * 60_000;
/** A sweep starts no further event after this, before the release stops it (BIL-163). */
export const WORK_TIME_MS = 3 * 60_000;
/** The most stored events one sweep takes (BIL-167). */
export const MAX_EVENTS = 10_000;

export function startReport(): SweepReport {
  return {
    listed: 0,
    stored: 0,
    listing: 'running',
    due: 0,
    taken: 0,
    failures: {},
    sweep: 'running',
    orders: { taken: 0, unfinished: 0, failures: {} },
  };
}

/** One more order taken, which failed with `code` or did not. */
export function countTaken(
  soFar: SweepReport,
  code: string | undefined,
): SweepReport {
  const { taken, failures } = soFar.orders;
  return {
    ...soFar,
    orders: {
      ...soFar.orders,
      taken: taken + 1,
      failures: code === undefined ? failures : countFailure(failures, code),
    },
  };
}

/**
 * What is left of the orders. Those unfinished for over an hour are the sweep's failure, and its
 * only one that an order makes (BIL-229). Asked before any message is worked off.
 */
export function countLeft(
  soFar: SweepReport,
  {
    unfinished,
    overdue,
  }: { readonly unfinished: number; readonly overdue: number },
): SweepReport {
  return {
    ...soFar,
    orders: { ...soFar.orders, unfinished },
    failures: overdue > 0 ? { membership_not_ended: overdue } : {},
  };
}

export function hasTime(startedAt: Date, now: Date, limitMs: number): boolean {
  return now.getTime() - startedAt.getTime() < limitMs;
}

export function countFailure(
  failures: SweepReport['failures'],
  code: string,
): SweepReport['failures'] {
  return { ...failures, [code]: (failures[code] ?? 0) + 1 };
}

/** The code of an event that failed, or `undefined` when it did not (BIL-118, BIL-119). */
export function failureCode(answer: ProcessResult): string | undefined {
  if (answer.kind === 'failed') {
    return answer.code;
  }
  return answer.kind === 'processed' && answer.outcome === 'failed'
    ? 'event_given_up'
    : undefined;
}
