// Rows of the Storyteller dashboard: its attempts now, over time, and by kind of step and mode.
import { curve } from '../../builders/curve.ts';
import { figure } from '../../builders/figure.ts';
import type { Row } from '../../builders/page.ts';
import { table } from '../../builders/table.ts';
import { ATTEMPTS, cost } from '../../metrics/storyteller.ts';
import {
  PERCENTILES,
  RANGE,
  count,
  duration,
  failedShare,
  failedShareInRange,
  rate,
} from '../../metrics/work.ts';

const ENDED =
  'An attempt is one try to write a passage or a setup; it ends published or failed.';

const COST_KNOWN =
  'Known is the cost that a call stated when it ended; a cost that is settled or corrected later is not in this figure, and the ledger of Usage holds the truth.';

const percentiles = PERCENTILES.map(([legend, quantile]) => ({
  expr: duration(ATTEMPTS, quantile),
  legend,
}));

export const now: Row = {
  panels: [
    figure({
      title: 'Attempts now',
      description: `How many attempts of the Storyteller ended each second, now. ${ENDED} No data means that none ended, which is normal while nobody plays.`,
      unit: 'ops',
      min: 0,
      queries: [{ expr: rate(ATTEMPTS, ATTEMPTS.counted), legend: 'ended' }],
    }),
    figure({
      title: 'Failed attempts now',
      description:
        'The share of the ended attempts that failed. Zero where none failed, no data where none ended. Above zero for longer than a moment: see the reason in the row Attempts, then the records under Failures, each with its trace.',
      unit: 'percent',
      min: 0,
      max: 100,
      failures: true,
      queries: [{ expr: failedShare(ATTEMPTS), legend: 'failed' }],
    }),
    figure({
      title: 'Attempt duration now',
      description:
        'How long an attempt took from its start to its end: half of them, 95 and 99 of a hundred took at most this long. An attempt waits for the model, so a minute is normal. A rise: see the duration of the model calls below.',
      unit: 's',
      min: 0,
      queries: percentiles,
    }),
    figure({
      title: 'Known cost now',
      description: `What the model calls cost in US dollars for each hour, at the rate of now. ${COST_KNOWN} A sudden rise: see by model which calls became dearer or more.`,
      unit: 'currencyUSD',
      min: 0,
      queries: [{ expr: cost(), legend: 'dollars an hour' }],
    }),
  ],
};

const BY_END =
  'offscreen_story_attempt_outcome, offscreen_story_attempt_reason';
const BY_KIND = 'offscreen_story_step_kind, offscreen_story_mode';

export const attempts: Row = {
  title: 'Attempts',
  panels: [
    curve({
      title: 'Attempts by outcome and reason',
      description: `The attempts that ended each second, by outcome and, where they failed, by reason. ${ENDED} The first attempt of a kind in a process shows no rise; the table counts it. A reason that grows: read its records under Failures.`,
      unit: 'ops',
      width: 8,
      min: 0,
      many: true,
      queries: [
        {
          expr: rate(ATTEMPTS, ATTEMPTS.counted, BY_END),
          legend:
            '{{offscreen_story_attempt_outcome}} {{offscreen_story_attempt_reason}}',
        },
      ],
    }),
    curve({
      title: 'Failed attempts',
      traces: ATTEMPTS.name,
      description:
        'The share of the ended attempts that failed. Set it beside the marks of a new version and beside the failed model calls below: a rise of both points to the supplier, a rise of this one alone to our own code, a limit of spending, or players who cancel or pause: the reason says which.',
      unit: 'percent',
      width: 8,
      min: 0,
      max: 100,
      failures: true,
      queries: [{ expr: failedShare(ATTEMPTS), legend: 'failed' }],
    }),
    curve({
      title: 'Attempt duration',
      traces: ATTEMPTS.name,
      description:
        'How long an attempt took from its start to its end: the median, the 95th and the 99th percentile, estimated from the buckets of a histogram. Anything above 10 minutes reads as 10 minutes. An attempt that recovery ends long after its start counts with its whole age.',
      unit: 's',
      width: 8,
      min: 0,
      queries: percentiles,
    }),
    table({
      title: 'Attempts by kind and mode',
      description:
        'Each kind of step (an opening, a continuation, a setup) and each mode (live or scripted) over the chosen time range: how many attempts ended, the share that failed, and the duration that 95 of a hundred stayed under. Sort by a column to find the kind that fails or is slow.',
      height: 8,
      columns: [
        {
          name: 'Ended',
          unit: 'short',
          expr: `${count(ATTEMPTS, ATTEMPTS.counted, BY_KIND)} > 0`,
        },
        {
          name: 'Failed',
          unit: 'percent',
          failures: true,
          expr: failedShareInRange(ATTEMPTS, BY_KIND),
        },
        {
          name: 'Duration p95',
          unit: 's',
          expr: duration(ATTEMPTS, '0.95', BY_KIND, RANGE),
        },
      ],
    }),
  ],
};
