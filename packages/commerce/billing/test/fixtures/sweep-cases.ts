// What a sweep reads, writes and reports in the unit cases.
import type { ExpectedStatement } from '@offscreen/db/testing';
import type { SweepService } from '../../src/events/sweep.service.js';
import type { SweepReport } from '../../src/events/sweep.rules.js';
import { eventRow, ticket } from './facts.js';

export const NOTHING_DONE = {
  listed: 0,
  stored: 0,
  listing: 'complete',
  due: 0,
  taken: 0,
  failures: {},
  orders: { taken: 0, unfinished: 0, failures: {} },
  sweep: 'running',
};

/** The events a sweep finds unprocessed, asked for once, up to the most it takes. */
export function makeDue(...ids: readonly string[]): ExpectedStatement {
  return {
    statement: /^select "stripe_event_id" from "billing_event" where/,
    values: [10_000],
    answer: ids.map((id) => ({ stripe_event_id: id })),
  };
}

/** What processing one `customer.subscription.updated` reads and writes. */
export function makeWork(
  id: string,
  outcome: string,
  attempts = 1,
): readonly ExpectedStatement[] {
  return [
    {
      statement: /^update "billing_event" set "claimed_at" = now\(\)/,
      values: [id],
      answer: [eventRow({ stripeEventId: id, attempts })],
    },
    ticket,
    // A failed attempt releases its claim instead, which the case scripts itself.
    ...(outcome === 'gone'
      ? [
          {
            statement:
              /^update "billing_event" set "claimed_at" = \$1, "processed_at" = now\(\), "outcome"/,
            values: ['gone', id],
          },
        ]
      : []),
  ];
}

/** A sweep, with each report it gave. */
export async function sweep(service: SweepService) {
  const reports: SweepReport[] = [];
  const last = await service.reconcileBilling((report) => reports.push(report));
  return { last, reports };
}
