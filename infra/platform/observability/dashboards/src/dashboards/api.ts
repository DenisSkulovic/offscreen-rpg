// The API dashboard: which requests of the API fail or are slow, in total and by method and route.
import type { Page } from '../builders/page.ts';
import { records } from '../builders/records.ts';
import { API } from '../metrics/work.ts';
import { CHOSEN_RECORDS, processes, requests } from './requests.ts';

export const api: Page = {
  name: 'api',
  title: 'Offscreen | API',
  level: 'service',
  variables: [processes(API)],
  rows: [
    ...requests(API),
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
