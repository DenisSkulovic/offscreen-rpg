// A row of the Overview dashboard. Whether data arrives at all: the last report of each process, and the stores of the group.
import { curve } from '../../builders/curve.ts';
import type { Row } from '../../builders/page.ts';

export const arrival: Row = {
  panels: [
    curve({
      title: 'Last runtime sample age',
      description:
        'Recent telemetry is not application readiness; missing data is unknown, not zero.',
      unit: 's',
      queries: [
        {
          expr: 'time() - max by (job, instance) (timestamp(nodejs_eventloop_utilization_ratio))',
          legend: '{{job}} / {{instance}}',
        },
      ],
    }),
    curve({
      title: 'Backend scrape success',
      description:
        '1 = metrics scrape succeeded, 0 = scrape failed; absence is unknown.',
      unit: 'none',
      queries: [
        {
          expr: 'up{job=~"collector|prometheus|loki|tempo"}',
          legend: '{{job}}',
        },
      ],
    }),
  ],
};
