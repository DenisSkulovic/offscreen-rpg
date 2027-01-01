// A row of the Worker dashboard: the records of what failed.
import { records } from '../../builders/records.ts';
import type { Row } from '../../builders/page.ts';

export const failures: Row = {
  title: 'Failures',
  panels: [
    records({
      title: 'Recent failed Activities and refused model calls',
      description:
        'Past events, not what is broken now. A failed Activity names its unit; its trace id opens the trace. A refused call names why the supplier refused our own account. The failed attempts of the Storyteller are on its own dashboard. An empty list does not mean nothing failed.',
      queries: [
        {
          expr: '{service_name="game-worker"} |= "activity failed" | line_format "{{.activity}} failed, unit {{.unitId}}"',
        },
        {
          expr: '{service_name="game-worker"} |= "model call refused for the supplier account" | line_format "{{__line__}}: {{.reason}}"',
        },
      ],
    }),
  ],
};
