// Rows of the Worker dashboard. Whether the Worker is full, and whether its sources hand out work.
import { curve } from '../../builders/curve.ts';
import type { Row } from '../../builders/page.ts';
import { PERCENTILES } from '../../metrics/work.ts';
import {
  connected,
  inHand,
  limit,
  state,
  unstarted,
  wait,
} from '../../metrics/worker.ts';
import { CHOSEN, SOURCE, SOURCE_NAME } from './chosen.ts';

export const capacity: Row = {
  title: 'Capacity',
  panels: [
    curve({
      title: 'Work in hand against the limit',
      description:
        'The units that run, and the units that may run at once, summed over the chosen roles and processes. Where the two lines meet the Worker is full: work waits, and the wait beside it rises.',
      unit: 'short',
      width: 8,
      min: 0,
      queries: [
        { expr: inHand(CHOSEN), legend: 'in hand' },
        { expr: limit(CHOSEN), legend: 'limit' },
      ],
    }),
    curve({
      title: 'Wait before starting',
      description:
        'How long a unit waited between being offered and starting: the median, the 95th and the 99th percentile, where the transport tells. A rising wait with work in hand at the limit means too little capacity; with free capacity, look at the source.',
      unit: 's',
      width: 8,
      min: 0,
      queries: PERCENTILES.map(([legend, quantile]) => ({
        expr: wait(CHOSEN, quantile),
        legend,
      })),
    }),
    curve({
      title: 'Units never started',
      description:
        'The units each second that the Worker took and could not start: an Activity whose input did not decode or that is not registered, and a failed Workflow task. Anything above zero is a fault of a release: the table by activity names the kind.',
      unit: 'ops',
      width: 8,
      min: 0,
      failures: true,
      queries: [{ expr: unstarted(CHOSEN), legend: 'never started' }],
    }),
  ],
};

export const sources: Row = {
  title: 'Sources',
  panels: [
    curve({
      title: 'Source connected',
      description:
        'For each role and source, 1 while the service that hands out its units answers every chosen process, 0 while it does not answer one of them. At 0 no work arrives: look at Temporal or the broker. A gap means that the Worker reported nothing.',
      unit: 'short',
      min: 0,
      max: 1,
      queries: [{ expr: connected(CHOSEN, SOURCE), legend: SOURCE_NAME }],
    }),
    curve({
      title: 'Source state',
      description:
        'For each role and source, how many processes are in each state. `RUNNING` takes work; any other state that stays means a process that starts, drains or has failed: look at its records.',
      unit: 'short',
      min: 0,
      queries: [
        {
          expr: state(CHOSEN, SOURCE),
          legend: `${SOURCE_NAME} {{offscreen_worker_source_state}}`,
        },
      ],
    }),
  ],
};
