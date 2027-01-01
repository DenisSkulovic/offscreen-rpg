// Rows of the Worker dashboard. Its units of work as they are now, and over time.
import { curve } from '../../builders/curve.ts';
import { figure } from '../../builders/figure.ts';
import type { Row } from '../../builders/page.ts';
import {
  PERCENTILES,
  duration,
  failedShare,
  rate,
} from '../../metrics/work.ts';
import { inHand, limit } from '../../metrics/worker.ts';
import { CHOSEN, UNITS } from './chosen.ts';

const FAILED =
  'A unit failed when its Activity threw, whether it is tried again or given up for good; a unit that a stop, a reset or a pause cut off counts too, so a release shows as a short rise.';

const percentiles = PERCENTILES.map(([legend, quantile]) => ({
  expr: duration(UNITS, quantile),
  legend,
}));

export const now: Row = {
  panels: [
    figure({
      title: 'Units now',
      description:
        'How many units of work the Worker ended each second, now: Activities and Stripe events, whatever their outcome. No data means that it measured none. A fall to zero while work is offered means that the Worker takes none: look at the sources below.',
      unit: 'ops',
      min: 0,
      queries: [{ expr: rate(UNITS, UNITS.counted), legend: 'ended' }],
    }),
    figure({
      title: 'Failed units now',
      description: `The share of the ended units that failed. ${FAILED} Zero where none failed, no data where none ended. Above zero for longer than a moment: find the Activity in the table by activity, then its records at the bottom.`,
      unit: 'percent',
      min: 0,
      max: 100,
      failures: true,
      queries: [{ expr: failedShare(UNITS), legend: 'failed' }],
    }),
    figure({
      title: 'Unit duration now',
      description:
        'How long a unit ran: half of them, 95 and 99 of a hundred ran at most this long. A unit that writes a passage waits for the model, so minutes are normal there: compare by activity before you call it slow.',
      unit: 's',
      min: 0,
      queries: percentiles,
    }),
    figure({
      title: 'Work in hand now',
      description:
        'The units that run now, as a share of the units that may run at once. Near 100 the Worker is full and new work waits: look at the wait before starting, then add processes or raise the limit.',
      unit: 'percent',
      min: 0,
      max: 100,
      queries: [
        {
          expr: `100 * ${inHand(CHOSEN)} / ${limit(CHOSEN)}`,
          legend: 'of the limit',
        },
      ],
    }),
  ],
};

export const overTime: Row = {
  title: 'Over time',
  panels: [
    curve({
      title: 'Units by outcome',
      description:
        'The units that ended each second, by outcome: completed, cancelled on request, deferred (offered again without counting as a failure), retried, and dead-lettered, which is given up for good. Dead-lettered units are lost work: find their Activity in the table by activity. A gap means that nothing was measured.',
      unit: 'ops',
      width: 8,
      min: 0,
      many: true,
      queries: [
        {
          expr: rate(UNITS, UNITS.counted, 'offscreen_worker_outcome'),
          legend: '{{offscreen_worker_outcome}}',
        },
      ],
    }),
    curve({
      title: 'Failed units',
      traces: UNITS.name,
      description: `The share of the ended units that failed. ${FAILED} A rise together with the duration points to what the units wait for: look at Node runtime, under cause at the top.`,
      unit: 'percent',
      width: 8,
      min: 0,
      max: 100,
      failures: true,
      queries: [{ expr: failedShare(UNITS), legend: 'failed' }],
    }),
    curve({
      title: 'Unit duration',
      traces: UNITS.name,
      description:
        'How long a unit ran: the median, the 95th and the 99th percentile, estimated from the buckets of a histogram. A 99th percentile that leaves the median behind means that some units hang: find the Activity in the table by activity.',
      unit: 's',
      width: 8,
      min: 0,
      queries: percentiles,
    }),
  ],
};
