// The Storyteller dashboard: do attempts succeed, how long do they take, what do its model calls cost,
// and which attempts failed.
import type { Page } from '../../builders/page.ts';
import { records } from '../../builders/records.ts';
import { CHOSEN_RECORDS } from '../requests.ts';
import { attempts, now } from './attempts.ts';
import { calls, spending } from './calls.ts';

export const storyteller: Page = {
  name: 'storyteller',
  title: 'Offscreen | Storyteller',
  level: 'service',
  variables: [
    {
      name: 'instance',
      label: 'Instance',
      values:
        'label_values(nodejs_eventloop_utilization_ratio{service_name="game-worker"}, instance)',
    },
  ],
  rows: [
    now,
    attempts,
    calls,
    spending,
    {
      title: 'Failures',
      panels: [
        records({
          title: 'Recent failed attempts',
          description:
            'The latest attempts that failed, each with its reason, its story and its attempt: past events, not what is broken now. The trace id of a record opens its trace, with the model and tool calls of its turn; an attempt that recovery or erasure ended has no span of a turn, and its calls are found by the id of the attempt. An empty list does not mean that nothing failed: export is best-effort.',
          queries: [
            {
              expr: `{service_name="game-worker"} |= "story attempt ended" ${CHOSEN_RECORDS} | outcome="failed" | line_format "{{.outcome}} {{.reason}} story {{.storyId}} attempt {{.attemptId}}"`,
            },
          ],
        }),
      ],
    },
  ],
};
