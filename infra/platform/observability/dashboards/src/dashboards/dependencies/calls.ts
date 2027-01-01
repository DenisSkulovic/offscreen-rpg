// Rows of the Dependencies dashboard: which dependency fails now, each by program, and one row for each
// dependency with its calls by outcome, the share that failed, their duration and a table by operation.
import { curve } from '../../builders/curve.ts';
import { figure } from '../../builders/figure.ts';
import type { Row } from '../../builders/page.ts';
import { table } from '../../builders/table.ts';
import {
  type Called,
  DEPENDENCIES,
  type Dependency,
  POSTGRES,
} from '../../metrics/dependencies.ts';
import {
  PERCENTILES,
  RANGE,
  duration,
  failedShare,
  failedShareInRange,
  rate,
} from '../../metrics/work.ts';

const MEASURED =
  'Measured by each program around its own call, so it includes the network and says nothing of the server itself.';

export const now: Row = {
  panels: DEPENDENCIES.map((of) =>
    figure({
      title: `${of.title} failed ${of.calls} now`,
      description: `The share of the ${of.calls} to ${of.title} that failed, now, from all chosen programs. Failed means: ${of.failure}. Zero where none failed, no data where no ${of.call} was made. Above zero: see in the row of ${of.title} which outcome and which operation it is. The first failure of a kind in a process shows no rise here; the table by operation counts it.`,
      unit: 'percent',
      min: 0,
      max: 100,
      failures: true,
      queries: [{ expr: failedShare(of), legend: 'failed' }],
    }),
  ),
};

/** One query that holds the same figure of several dependencies, each under its name. */
const each = <Of extends Called>(
  among: readonly Of[],
  figureOf: (of: Of) => string,
): string =>
  among
    .map(
      (of) =>
        `label_replace(${figureOf(of)}, "dependency", "${of.title}", "", "")`,
    )
    .join(' or ');

export const byProgram: Row = {
  title: 'By program',
  panels: [
    table({
      title: 'Calls by dependency and program',
      description: `Each dependency as each program (\`job\`) called it over the chosen time range: calls each second, the share that failed, and the duration that 95 of a hundred stayed under. ${MEASURED} Sort by a column to find the dependency that fails or is slow, and whether it is so for one program or for all: for all, look at the server; for one, at that program on Node runtime. PostgreSQL has no share, because its client cannot tell a failed query.`,
      height: 8,
      columns: [
        {
          name: 'Calls',
          unit: 'ops',
          expr: each(
            [POSTGRES, ...DEPENDENCIES],
            (of) => `${rate(of, of.counted, 'job', RANGE)} > 0`,
          ),
        },
        {
          name: 'Failed',
          unit: 'percent',
          failures: true,
          expr: each(DEPENDENCIES, (of) => failedShareInRange(of, 'job')),
        },
        {
          name: 'Duration p95',
          unit: 's',
          expr: each([POSTGRES, ...DEPENDENCIES], (of) =>
            duration(of, '0.95', 'job', RANGE),
          ),
        },
      ],
    }),
  ],
};

const durations = (of: Called, width: number) =>
  curve({
    title: `${of.title} ${of.call} duration`,
    description: `How long a ${of.call} to ${of.title} took: half of them, 95 and 99 of a hundred took at most this long, estimated from the buckets of a histogram. Anything above ${of.longest} reads as ${of.longest}. ${MEASURED} A 99th percentile that leaves the median behind means that some ${of.calls} wait.`,
    unit: 's',
    width,
    min: 0,
    queries: PERCENTILES.map(([legend, quantile]) => ({
      expr: duration(of, quantile),
      legend,
    })),
  });

export const postgres: Row = {
  title: POSTGRES.title,
  panels: [
    curve({
      title: 'PostgreSQL queries',
      description:
        'The queries each second that the pg client of each program finished, all of its pools together. Each statement of a transaction, begin and commit included, is one query. Failed queries are included and cannot be told apart. No data means that none was measured, not that there were none. For the pools and their waiting callers, see Node runtime.',
      unit: 'ops',
      min: 0,
      queries: [
        { expr: rate(POSTGRES, POSTGRES.counted, 'job'), legend: '{{job}}' },
      ],
    }),
    durations(POSTGRES, 12),
  ],
};

function row(of: Dependency): Row {
  return {
    title: of.title,
    panels: [
      curve({
        title: `${of.title} ${of.calls} by outcome`,
        description: `The ${of.calls} to ${of.title} each second, by how they ended, from all chosen programs. What counts as failed stands on the panel beside this one; every other outcome is normal. A gap means that nothing was measured, not that there were none.`,
        unit: 'ops',
        width: 8,
        min: 0,
        many: true,
        queries: [
          {
            expr: rate(of, of.counted, of.outcome),
            legend: `{{${of.outcome}}}`,
          },
        ],
      }),
      curve({
        title: `${of.title} failed ${of.calls}`,
        description: `The share of each program's ${of.calls} to ${of.title} that failed. Failed means: ${of.failure}. Failing for every program at once points to ${of.title} or the network; for one program, to that program. The first failure of a kind in a process shows no rise; the table by operation counts it.`,
        unit: 'percent',
        width: 8,
        min: 0,
        max: 100,
        failures: true,
        queries: [{ expr: failedShare(of, 'job'), legend: '{{job}}' }],
      }),
      durations(of, 8),
      table({
        title: `${of.title} ${of.calls} by operation`,
        description: `Each operation (\`${of.operation}\`) over the chosen time range: ${of.calls} each second, the share that failed, and the duration that 95 of a hundred stayed under. Sort by a column to find the operation that fails or is slow. The rate and the duration are empty for the first ${of.call} of a kind in a process; the share includes it.`,
        height: 8,
        columns: [
          {
            name: 'Calls',
            unit: 'ops',
            expr: `${rate(of, of.counted, of.operation, RANGE)} > 0`,
          },
          {
            name: 'Failed',
            unit: 'percent',
            failures: true,
            expr: failedShareInRange(of, of.operation),
          },
          {
            name: 'Duration p95',
            unit: 's',
            expr: duration(of, '0.95', of.operation, RANGE),
          },
        ],
      }),
    ],
  };
}

export const called: readonly Row[] = DEPENDENCIES.map(row);
