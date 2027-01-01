// What each service works on, and the queries that measure it: how much ended, what share failed, how
// long it took and when the service last reported. Written once, for Home and for the service's own page.

/** A service, and the histogram that measures each piece of its work. */
export interface Work {
  readonly title: string;
  /** Its `service_name`. */
  readonly name: string;
  /** The name of its dashboard. */
  readonly page: string;
  /** What it works on, in the singular: a request, a unit. */
  readonly work: string;
  /** Grafana's unit of its rate. */
  readonly unit: string;
  readonly histogram: string;
  /** The labels that choose what counts as work. */
  readonly counted: string;
  /** The labels that choose, of the counted work, what failed; and the words for it. */
  readonly failed: string;
  readonly failure: string;
}

/** A service that answers requests: those a caller gave up are measured apart. */
export interface Requests extends Work {
  readonly aborted: string;
  /** The routes that are not counted as its requests, in words. */
  readonly leftOut: string;
}

const REQUEST = {
  work: 'request',
  unit: 'reqps',
  histogram: 'http_server_request_duration_seconds',
  failed: 'http_response_status_code=~"5.."',
  failure: 'ended in a server error',
};

/** The requests of each outcome, but for the routes that are no requests of a user. */
const requests = (besides: string, leftOut: string) => ({
  leftOut,
  counted: `offscreen_http_outcome="completed",http_route!~"${besides}"`,
  aborted: `offscreen_http_outcome="aborted",http_route!~"${besides}"`,
});

export const API: Requests = {
  title: 'API',
  name: 'game-api',
  page: 'api',
  ...REQUEST,
  // A probe of health is no request of a user, and a stream of events lasts as long as it is read.
  ...requests(
    '/healthz/.*|/api/stories/:storyId/events|/api/dev/stories/:storyId/events',
    'health probes and the two event streams, which last as long as they are read',
  ),
};

export const WEB: Requests = {
  title: 'Web',
  name: 'game-web',
  page: 'web',
  ...REQUEST,
  // A probe of health and a report that a browser sends by itself are no requests of a user.
  ...requests(
    '/healthz/.*|/browser-reports',
    'health probes and the reports that browsers send by themselves',
  ),
};

export const WORKER: Work = {
  title: 'Worker',
  name: 'game-worker',
  page: 'worker',
  work: 'unit',
  unit: 'ops',
  histogram: 'messaging_process_duration_seconds',
  counted: 'offscreen_worker_outcome!=""',
  failed: 'offscreen_worker_outcome=~"retried|dead_lettered"',
  failure: 'failed, whether it is tried again or given up',
};

export const PERCENTILES = [
  ['p50', '0.5'],
  ['p95', '0.95'],
  ['p99', '0.99'],
] as const;

/** The window of a figure over time; a table looks over the whole chosen time range instead. */
export const MOMENT = '$__rate_interval';
export const RANGE = '$__range';

/** How much work with these labels ended each second, in total or for each value of the labels in `by`. */
export const rate = (
  of: Work,
  labels: string,
  by = '',
  window = MOMENT,
): string =>
  `sum${by && ` by (${by})`} (rate(${of.histogram}_count{service_name="${of.name}",${labels}}[${window}]))`;

/** The share of the counted work that failed, in percent: zero where none failed, nothing where none ended. */
export function failedShare(of: Work, by = ''): string {
  const all = rate(of, of.counted, by);
  // No failed series exists where none failed, so zero stands in where work ended.
  return `100 * (${rate(of, `${of.counted},${of.failed}`, by)} or 0 * ${all}) / (${all} > 0)`;
}

/**
 * How often something happened within the chosen time range, by a counter of it. A rate sees no rise in
 * a counter that appears at 1, and so misses the first of each process. Each series here belongs to one
 * process and never starts anew, so its last value less its value at the start of the range is exact,
 * and a series that did not exist then started from zero. A series that was not stored for the five
 * minutes before the range, as after an outage of the group, counts from zero too.
 */
export function happened(counter: string, by = ''): string {
  const last = `last_over_time(${counter}[${RANGE}])`;
  return `sum${by && ` by (${by})`} (${last} - (${counter} offset ${RANGE} or 0 * ${last}))`;
}

/** How much work with these labels ended within the chosen time range. */
export const count = (of: Work, labels: string, by = ''): string =>
  happened(`${of.histogram}_count{service_name="${of.name}",${labels}}`, by);

/** The share of the work counted within the chosen time range that failed, in percent, to the single unit. */
export function failedShareInRange(of: Work, by = ''): string {
  const all = count(of, of.counted, by);
  return `100 * (${count(of, `${of.counted},${of.failed}`, by)} or 0 * ${all}) / (${all} > 0)`;
}

/** How long the counted work took at most, for this share of it; nothing where none ended. */
export const duration = (
  of: Work,
  quantile: string,
  by = '',
  window = MOMENT,
): string =>
  `histogram_quantile(${quantile}, sum by (le${by && `, ${by}`}) (rate(${of.histogram}_bucket{service_name="${of.name}",${of.counted}}[${window}]))) >= 0`;

/** The seconds since a process of the service last sent a measurement, within the time range. */
export const sinceReport = (of: Work): string =>
  `time() - max(max_over_time(timestamp(nodejs_eventloop_utilization_ratio{service_name="${of.name}"})[$__range:15s]))`;
