// The Dependencies dashboard: which of PostgreSQL, Redis, object storage, Temporal, Stripe or the model supplier is slow or
// failing, as the programs measure their own calls, and how the caches in their memory do.
import type { Page } from '../../builders/page.ts';
import { caches } from './caches.ts';
import { byProgram, called, now, postgres } from './calls.ts';

/** What every process sends, so that every program and process can be chosen. */
const REPORT = 'nodejs_eventloop_utilization_ratio';

export const dependencies: Page = {
  name: 'dependencies',
  title: 'Offscreen | Dependencies',
  level: 'cause',
  variables: [
    { name: 'job', label: 'Job', values: `label_values(${REPORT}, job)` },
    {
      name: 'instance',
      label: 'Instance',
      values: `label_values(${REPORT}{job=~"\${job:regex}"}, instance)`,
    },
  ],
  rows: [now, byProgram, postgres, ...called, caches],
};
