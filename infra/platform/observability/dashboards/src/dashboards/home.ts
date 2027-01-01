// The Home dashboard: whether the programs are well. The alerts that fire, then for each service its
// rate, the share that failed, its duration and its last report.
import { alerts } from '../builders/alerts.ts';
import { figure } from '../builders/figure.ts';
import type { Page, Row } from '../builders/page.ts';

/** What a service does, and the series that measure it. */
interface Service {
  readonly title: string;
  /** Its `service_name`. */
  readonly name: string;
  /** What it works on, in the singular: a request, a unit. */
  readonly work: string;
  readonly unit: string;
  /** The histogram of its work, and the labels that choose what counts as work. */
  readonly histogram: string;
  readonly counted: string;
  /** The labels that choose the work that failed. */
  readonly failed: string;
  readonly failure: string;
}

/** The dashboard that a figure of a service opens, until each service has its own. */
const OPENS = 'overview';

const PERCENTILES = [
  ['p50', '0.5'],
  ['p95', '0.95'],
  ['p99', '0.99'],
] as const;

function service(of: Service): Row {
  const ended = (labels: string): string =>
    `sum(rate(${of.histogram}_count{service_name="${of.name}",${labels}}[$__rate_interval]))`;
  const all = ended(of.counted);
  return {
    title: of.title,
    panels: [
      figure({
        title: `${of.title} ${of.work}s`,
        description: `How many ${of.work}s the ${of.title} ended each second, now. No data means that it measured none, not that it is idle. A sudden fall with no fall in use is a symptom: a click opens the Overview.`,
        unit: of.unit,
        min: 0,
        opens: OPENS,
        queries: [{ expr: all, legend: `${of.work}s` }],
      }),
      figure({
        title: `${of.title} failed ${of.work}s`,
        description: `The share of the ${of.title}'s ${of.work}s that ${of.failure}. Zero where it ended ${of.work}s and none failed; no data where it ended none. Anything above zero that stays is a symptom: a click opens the Overview with the records of the failures.`,
        unit: 'percent',
        min: 0,
        max: 100,
        failures: true,
        opens: OPENS,
        queries: [
          {
            // Zero where work ended and none of it failed: then no failed series exists to divide.
            // Nothing where no work ended.
            expr: `100 * (${ended(`${of.counted},${of.failed}`)} or 0 * ${all}) / (${all} > 0)`,
            legend: 'failed',
          },
        ],
      }),
      figure({
        title: `${of.title} ${of.work} duration`,
        description: `How long a ${of.work} of the ${of.title} took: half of them, 95 and 99 of a hundred took at most this long. A 95th percentile that rises while the median stays means that some ${of.work}s are slow: a click opens the Overview; then look at Node runtime, under cause at the top. No data where none ended.`,
        unit: 's',
        min: 0,
        opens: OPENS,
        queries: PERCENTILES.map(([legend, quantile]) => ({
          expr: `histogram_quantile(${quantile}, sum by (le) (rate(${of.histogram}_bucket{service_name="${of.name}",${of.counted}}[$__rate_interval]))) >= 0`,
          legend,
        })),
      }),
      figure({
        title: `${of.title} last report`,
        description: `How long ago a process of the ${of.title} last sent a measurement, within the chosen time range. More than a minute means that it stopped or cannot reach the Collector; no data means that none reported in the range. A click opens Telemetry; then look at the process itself.`,
        unit: 's',
        min: 0,
        opens: 'telemetry',
        queries: [
          {
            expr: `time() - max(max_over_time(timestamp(nodejs_eventloop_utilization_ratio{service_name="${of.name}"})[$__range:15s]))`,
            legend: 'since the last report',
          },
        ],
      }),
    ],
  };
}

/** The requests that got an answer. Those the caller gave up are not counted, nor the routes named with each service. */
const REQUESTS = {
  work: 'request',
  unit: 'reqps',
  histogram: 'http_server_request_duration_seconds',
  failed: 'http_response_status_code=~"5.."',
  failure: 'ended in a server error',
};

export const home: Page = {
  name: 'home',
  title: 'Offscreen | Home',
  level: 'start',
  rows: [
    {
      panels: [
        alerts({
          title: 'Alerts that fire',
          description:
            'Every alert rule that fires now. An empty list means that none fires, not that all is well: the rows below show what no rule watches. Each alert names where to look.',
        }),
      ],
    },
    service({
      title: 'API',
      name: 'game-api',
      ...REQUESTS,
      // A probe of health is no request of a user, and a stream of events lasts as long as it is read.
      counted:
        'offscreen_http_outcome="completed",http_route!~"/healthz/.*|/api/stories/:storyId/events|/api/dev/stories/:storyId/events"',
    }),
    service({
      title: 'Web',
      name: 'game-web',
      ...REQUESTS,
      // A probe of health and a report that a browser sends by itself are no requests of a user.
      counted:
        'offscreen_http_outcome="completed",http_route!~"/healthz/.*|/browser-reports"',
    }),
    service({
      title: 'Worker',
      name: 'game-worker',
      work: 'unit',
      unit: 'ops',
      histogram: 'messaging_process_duration_seconds',
      counted: 'offscreen_worker_outcome!=""',
      failed: 'offscreen_worker_outcome=~"retried|dead_lettered"',
      failure: 'failed, whether it is tried again or given up',
    }),
  ],
};
