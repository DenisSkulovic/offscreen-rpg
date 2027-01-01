// Rows of the Worker dashboard. Its work over the chosen time range by role and source and by Activity,
// and its stops.
import type { Row } from '../../builders/page.ts';
import { type Column, table } from '../../builders/table.ts';
import {
  RANGE,
  duration,
  count,
  failedShareInRange,
  rate,
} from '../../metrics/work.ts';
import {
  cutOff,
  inHand,
  limit,
  neverStarted,
  stopDuration,
  stops,
  wait,
} from '../../metrics/worker.ts';
import { CHOSEN, SOURCE, UNITS } from './chosen.ts';

const ACTIVITY = 'offscreen_worker_unit_kind';

/** The columns that both tables have: what ended, what share failed, what was given up, how long it ran and waited, and what never started. */
const ended = (by: string): Column[] => [
  {
    name: 'Ended',
    unit: 'ops',
    expr: `${rate(UNITS, UNITS.counted, by, RANGE)} > 0`,
  },
  {
    name: 'Failed',
    unit: 'percent',
    failures: true,
    expr: failedShareInRange(UNITS, by),
  },
  {
    name: 'Given up',
    unit: 'short',
    failures: true,
    expr: `${count(UNITS, `${UNITS.counted},offscreen_worker_outcome="dead_lettered"`, by)} > 0`,
  },
  {
    name: 'Duration p95',
    unit: 's',
    expr: duration(UNITS, '0.95', by, RANGE),
  },
  { name: 'Wait p95', unit: 's', expr: wait(CHOSEN, '0.95', by, RANGE) },
  {
    name: 'Never started',
    unit: 'short',
    failures: true,
    expr: `${neverStarted(CHOSEN, by)} > 0`,
  },
];

export const byRoleAndSource: Row = {
  title: 'By role and source',
  panels: [
    table({
      title: 'Work by role and source',
      description:
        'Each role and source of the Worker: the units in hand now and their limit, then over the chosen time range the units ended each second, the share that failed, how many units were given up for good, the duration and the wait that 95 of a hundred stayed under, and how many units were never started. Sort by a column to find the source that is full, fails or is slow. A column is empty where nothing of its kind happened; the rate and the two durations are also empty for the first unit of a process, which the share and the two counts do include.',
      height: 8,
      columns: [
        { name: 'In hand', unit: 'short', expr: inHand(CHOSEN, SOURCE) },
        { name: 'Limit', unit: 'short', expr: limit(CHOSEN, SOURCE) },
        ...ended(SOURCE),
      ],
    }),
  ],
};

export const byActivity: Row = {
  title: 'By activity',
  panels: [
    table({
      title: 'Work by activity',
      description:
        'Each kind of unit (the Activity type, or `stripeEvent`) over the chosen time range: ended each second, the share that failed, how many were given up for good, the duration and the wait that 95 of a hundred stayed under, and how many were never started. Sort by a column to find the Activity that fails or hangs, then read its records at the bottom. The rate and the two durations are empty for the first unit of a kind in a process; the share and the two counts include it.',
      columns: ended(ACTIVITY),
    }),
  ],
};

export const stopping: Row = {
  title: 'Stopping',
  panels: [
    table({
      title: 'Stops by role and source',
      description:
        'The processes that noted an orderly stop within the chosen time range, for each role and source: how many there were, how long 95 of a hundred took from the signal until the source and its resources had stopped, and how many units they cut off. A unit that is cut off is offered again; many of them mean that the time to drain is too short.',
      height: 6,
      columns: [
        { name: 'Stops', unit: 'short', expr: stops(CHOSEN, SOURCE) },
        {
          name: 'Duration p95',
          unit: 's',
          expr: stopDuration(CHOSEN, SOURCE),
        },
        { name: 'Units cut off', unit: 'short', expr: cutOff(CHOSEN, SOURCE) },
      ],
    }),
  ],
};
