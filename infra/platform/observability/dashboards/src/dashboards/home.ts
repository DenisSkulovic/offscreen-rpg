// The Home dashboard: whether the programs are well. The alerts that fire, then for each service its
// rate, the share that failed, its duration and its last report.
import { alerts } from '../builders/alerts.ts';
import { figure } from '../builders/figure.ts';
import type { Page, Row } from '../builders/page.ts';
import {
  API,
  PERCENTILES,
  WEB,
  STORYTELLER,
  WORKER,
  type Work,
  duration,
  failedShare,
  rate,
  sinceReport,
} from '../metrics/work.ts';

function service(of: Work): Row {
  return {
    title: of.title,
    panels: [
      figure({
        title: `${of.title} ${of.work}s`,
        description: `How many ${of.work}s the ${of.title} ended each second, now. No data means that it measured none, not that it is idle. A sudden fall with no fall in use is a symptom: a click opens the ${of.title} dashboard.`,
        unit: of.unit,
        min: 0,
        opens: of.page,
        queries: [{ expr: rate(of, of.counted), legend: `${of.work}s` }],
      }),
      figure({
        title: `${of.title} failed ${of.work}s`,
        description: `The share of the ${of.title}'s ${of.work}s that ${of.failure}. Zero where it ended ${of.work}s and none failed; no data where it ended none. Anything above zero that stays is a symptom: a click opens the ${of.title} dashboard with the records of the failures.`,
        unit: 'percent',
        min: 0,
        max: 100,
        failures: true,
        opens: of.page,
        queries: [{ expr: failedShare(of), legend: 'failed' }],
      }),
      figure({
        title: `${of.title} ${of.work} duration`,
        description: `How long the ${of.work}s of the ${of.title} took: half of them, 95 and 99 of a hundred took at most this long. A 95th percentile that rises while the median stays means that some ${of.work}s are slow: a click opens the ${of.title} dashboard, which shows which of them and what they wait for. No data where none ended.`,
        unit: 's',
        min: 0,
        opens: of.page,
        queries: PERCENTILES.map(([legend, quantile]) => ({
          expr: duration(of, quantile),
          legend,
        })),
      }),
      figure({
        title: `${of.title} last report`,
        description: `How long ago a process that runs the ${of.title} last sent a measurement, within the chosen time range. More than a minute means that it stopped or cannot reach the Collector; no data means that none reported in the range. A click opens Telemetry; then look at the process itself.`,
        unit: 's',
        min: 0,
        opens: 'telemetry',
        queries: [{ expr: sinceReport(of), legend: 'since the last report' }],
      }),
    ],
  };
}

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
    service(API),
    service(WEB),
    service(WORKER),
    service(STORYTELLER),
  ],
};
