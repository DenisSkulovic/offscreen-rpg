// The Web dashboard: which requests of Web fail or are slow, and what real browsers measured on its pages.
import { curve } from '../builders/curve.ts';
import type { Page } from '../builders/page.ts';
import { records } from '../builders/records.ts';
import { table } from '../builders/table.ts';
import { VITALS, p75 } from '../metrics/vitals.ts';
import { RANGE, WEB } from '../metrics/work.ts';
import { CHOSEN, CHOSEN_RECORDS, processes, requests } from './requests.ts';

export const web: Page = {
  name: 'web',
  title: 'Offscreen | Web',
  level: 'service',
  variables: [processes(WEB)],
  rows: [
    ...requests(WEB),
    {
      title: 'Browsers',
      panels: [
        ...VITALS.map((vital) =>
          curve({
            title: vital.title,
            traces: WEB.name,
            description: `What real browsers reported on the pages of Web: three of four page views stayed under this value. Good is ${vital.good} (WEB-56). The line marks that limit. A closed tab may send nothing, so a gap means unknown. Above the line: find the page in the table below.`,
            unit: vital.unit,
            width: 8,
            min: 0,
            limit: vital.limit,
            queries: [{ expr: p75(vital, CHOSEN), legend: 'p75' }],
          }),
        ),
        table({
          title: 'Web Vitals by route',
          description:
            'The three Core Web Vitals for each route template as real browsers reported them over the chosen time range: the value that three of four page views stayed under. Sort by a column to find the page that is slow to show, slow to react or unstable. A route without a report in the range has no line.',
          height: 8,
          columns: VITALS.map((vital) => ({
            name: vital.title,
            unit: vital.unit,
            expr: p75(vital, CHOSEN, 'http_route', RANGE),
          })),
        }),
      ],
    },
    {
      title: 'Failures',
      panels: [
        records({
          title: 'Records of failed requests and browser errors',
          description:
            'The newest log records of Web requests that failed or were aborted, and of errors that browsers reported, each with its route template, error class and reference: the reference that a person quotes finds its record. Delivery is best-effort: an empty list does not prove that none failed.',
          queries: [
            {
              expr: `{service_name="game-web"} ${CHOSEN_RECORDS} |~ "request (failed|aborted)|browser error" | line_format "{{__line__}}: {{.status}} {{.method}} {{.route}} {{.errorClass}} {{.reference}}"`,
            },
          ],
        }),
      ],
    },
  ],
};
