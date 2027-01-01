// A row of the Worker dashboard. The attempts of the Storyteller, counted from log records until they are measured, and the records of what failed.
import { curve } from '../../builders/curve.ts';
import { records } from '../../builders/records.ts';
import type { Row } from '../../builders/page.ts';

export const attempts: Row = {
  title: 'Storyteller attempts',
  panels: [
    curve({
      title: 'Storyteller attempts ended per interval',
      description:
        'Estimated from delivered logs; export is best-effort. One `story attempt ended` record per end: published or failed, with its reason.',
      unit: 'short',
      store: 'logs',
      draw: 'bars',
      interval: '1m',
      width: 24,
      queries: [
        {
          expr: 'sum by (outcome, reason) (count_over_time({service_name="game-worker"} |= "story attempt ended" [$__auto]))',
          legend: '{{outcome}} {{reason}}',
        },
      ],
    }),
    records({
      title:
        'Recent failed Storyteller attempts, failed Activities and refused model calls',
      description:
        'Past events, not what is broken now. An attempt record names its story and attempt; its trace id opens the trace. A refused call names why the supplier refused our own account. An empty list does not mean nothing failed.',
      queries: [
        {
          expr: '{service_name="game-worker"} |= "story attempt ended" | outcome="failed" | line_format "{{.outcome}} {{.reason}} story {{.storyId}} attempt {{.attemptId}}"',
        },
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
