// The API dashboard: which requests of the API fail or are slow, in total and by method and route,
// and how many event streams it holds open and why they end.
import { curve } from '../builders/curve.ts';
import type { Page } from '../builders/page.ts';
import { records } from '../builders/records.ts';
import { table } from '../builders/table.ts';
import { API, happened } from '../metrics/work.ts';
import { CHOSEN, CHOSEN_RECORDS, processes, requests } from './requests.ts';

const streams = (metric: string): string =>
  `offscreen_http_stream_${metric}{service_name="game-api",${CHOSEN}}`;

export const api: Page = {
  name: 'api',
  title: 'Offscreen | API',
  level: 'service',
  variables: [processes(API)],
  rows: [
    ...requests(API),
    {
      title: 'Event streams',
      panels: [
        curve({
          title: 'Open event streams',
          description:
            'The pages that the chosen processes keep up to date now, by kind of stream. A level near the limit of the processes means that further pages are refused, which shows as requests with status 429; a sudden fall points to the ends below this curve. No data means that none was measured, not that none was open.',
          unit: 'short',
          width: 24,
          min: 0,
          queries: [
            {
              expr: `sum by (offscreen_stream_kind) (${streams('open')})`,
              legend: '{{offscreen_stream_kind}}',
            },
          ],
        }),
        table({
          title: 'Ended event streams',
          description:
            'How many streams ended over the chosen time range, by kind and reason. `reader_left` is the ordinary end. Many of `no_answer` point to the database, many of `source_failed` to the API, `stopping` follows a restart, and `not_allowed` follows a sign-out or a lost right. A failed notice to pages is no end of a stream: see the Redis commands on Dependencies.',
          columns: [
            {
              name: 'Ends',
              unit: 'short',
              expr: `${happened(streams('ended_total'), 'offscreen_stream_kind, offscreen_stream_end')} > 0`,
            },
          ],
        }),
      ],
    },
    {
      title: 'Failures',
      panels: [
        records({
          title: 'Records of failed requests',
          description:
            'The newest log records of requests that ended with status 500 or higher, and of exceptions. One failure can appear as both, with the same request ID, so these are records, not a count. Open a record for its fields and the link to its trace. Delivery is best-effort: an empty list does not prove that none failed.',
          queries: [
            {
              expr: `{service_name="game-api"} ${CHOSEN_RECORDS} |~ "request (completed|failed|aborted)" | status >= 500 | __error__="" | line_format "{{__line__}}: {{.status}} {{.method}} {{.route}} {{.requestId}}"`,
            },
            {
              expr: `{service_name="game-api"} ${CHOSEN_RECORDS} |= "request exception" | line_format "{{__line__}}: {{.status}} {{.code}} {{.requestId}}"`,
            },
          ],
        }),
      ],
    },
  ],
};
