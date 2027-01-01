// The rows that the API and Web have alike: their requests as they are now, over time, and by method
// and route template.
import { curve } from '../builders/curve.ts';
import { figure } from '../builders/figure.ts';
import type { Row, Variable } from '../builders/page.ts';
import { table } from '../builders/table.ts';
import {
  PERCENTILES,
  type Requests,
  RANGE,
  duration,
  failedShare,
  failedShareInRange,
  rate,
} from '../metrics/work.ts';

/** The filter by which every query keeps to the processes chosen at the top. */
export const CHOSEN = 'instance=~"${instance:regex}"';

/** The same filter for log records, which name the process by another label. */
export const CHOSEN_RECORDS = '| service_instance_id=~"${instance:regex}"';

/** The choice of the processes of a service, by what they send of their requests. */
export const processes = (of: Requests): Variable => ({
  name: 'instance',
  label: 'Instance',
  values: `label_values(${of.histogram}_count{service_name="${of.name}"}, instance)`,
});

const BY_ROUTE = 'http_request_method, http_route';

/** A request that matched no route has none: it gets a name, so that its line can be read. */
const named = (expr: string): string =>
  `label_replace(${expr}, "http_route", "unclassified", "http_route", "")`;

const leftOut = (of: Requests): string => `Left out: ${of.leftOut}.`;

function now(of: Requests): Row {
  const left = leftOut(of);
  return {
    panels: [
      figure({
        title: 'Requests now',
        description: `How many requests the ${of.title} answered each second, now. ${left} No data means that it measured none.`,
        unit: 'reqps',
        min: 0,
        queries: [{ expr: rate(of, of.counted), legend: 'answered' }],
      }),
      figure({
        title: 'Failed requests now',
        description: `The share of the answered requests that ended in a server error (status 500 or higher). Zero where none failed, no data where none was answered. Above zero for longer than a moment: find the route in the table, then its records under Failures.`,
        unit: 'percent',
        min: 0,
        max: 100,
        failures: true,
        queries: [{ expr: failedShare(of), legend: 'failed' }],
      }),
      figure({
        title: 'Aborted requests now',
        description: `How many requests each second ended without an answer, because the caller went away or the connection broke. A few are normal; many at once, with a rising duration, mean that callers give up waiting.`,
        unit: 'reqps',
        min: 0,
        queries: [{ expr: rate(of, of.aborted), legend: 'aborted' }],
      }),
      figure({
        title: 'Request duration now',
        description: `How long an answered request took: half of them, 95 and 99 of a hundred took at most this long. Anything above 10 s reads as 10 s. A high 95th percentile: find the route in the table, then look at Node runtime, under cause at the top.`,
        unit: 's',
        min: 0,
        queries: PERCENTILES.map(([legend, quantile]) => ({
          expr: duration(of, quantile),
          legend,
        })),
      }),
    ],
  };
}

function overTime(of: Requests): Row {
  const left = leftOut(of);
  return {
    title: 'Over time',
    panels: [
      curve({
        title: 'Requests',
        description: `The requests of the ${of.title} each second: those it answered, and those that ended without an answer. ${left} A gap means that nothing was measured, not that there were none.`,
        unit: 'reqps',
        width: 8,
        min: 0,
        queries: [
          { expr: rate(of, of.counted), legend: 'answered' },
          { expr: rate(of, of.aborted), legend: 'aborted' },
        ],
      }),
      curve({
        title: 'Failed requests',
        traces: of.name,
        description: `The share of the answered requests that ended in a server error. Set it beside the marks of a new version and beside the duration: a rise of both at once points to what the requests wait for: look at Node runtime, under cause at the top.`,
        unit: 'percent',
        width: 8,
        min: 0,
        max: 100,
        failures: true,
        queries: [{ expr: failedShare(of), legend: 'failed' }],
      }),
      curve({
        title: 'Request duration',
        traces: of.name,
        description: `How long an answered request took: the median, the 95th and the 99th percentile, estimated from the buckets of a histogram. Anything above 10 s reads as 10 s. A 99th percentile that leaves the median behind means that some requests wait: look at Node runtime.`,
        unit: 's',
        width: 8,
        min: 0,
        queries: PERCENTILES.map(([legend, quantile]) => ({
          expr: duration(of, quantile),
          legend,
        })),
      }),
    ],
  };
}

function byRoute(of: Requests): Row {
  return {
    title: 'By method and route',
    panels: [
      table({
        title: 'Requests by method and route',
        description: `Each route template of the ${of.title} over the chosen time range: answered requests each second, the share of them that failed, aborted requests each second, and the duration that 95 of a hundred stayed under. Sort by a column to find the route that fails or is slow, then narrow the time range to see when. \`unclassified\` matched no route. A route without a request in the range has no line.`,
        columns: [
          {
            name: 'Answered',
            unit: 'reqps',
            expr: named(`${rate(of, of.counted, BY_ROUTE, RANGE)} > 0`),
          },
          {
            name: 'Failed',
            unit: 'percent',
            failures: true,
            expr: named(failedShareInRange(of, BY_ROUTE)),
          },
          {
            name: 'Aborted',
            unit: 'reqps',
            expr: named(`${rate(of, of.aborted, BY_ROUTE, RANGE)} > 0`),
          },
          {
            name: 'Duration p95',
            unit: 's',
            expr: named(duration(of, '0.95', BY_ROUTE, RANGE)),
          },
        ],
      }),
    ],
  };
}

export function requests(service: Requests): Row[] {
  const of = {
    ...service,
    counted: `${service.counted},${CHOSEN}`,
    aborted: `${service.aborted},${CHOSEN}`,
  };
  return [now(of), overTime(of), byRoute(of)];
}
