// A row of the Worker dashboard. The Activities of the Worker and the attempts of the Storyteller, counted from log records.
import { curve } from '../../builders/curve.ts';
import { records } from '../../builders/records.ts';
import type { Row } from '../../builders/page.ts';

export const attempts: Row = {
  title: 'Gameplay | observed log events, not current story state',
  panels: [
    curve({
      title: 'Worker activity duration p95 by activity',
      description:
        'Estimated from delivered logs; export is best-effort. From `activity completed` only; failed and cancelled executions are not included.',
      unit: 'ms',
      store: 'logs',
      draw: 'points',
      interval: '1m',
      queries: [
        {
          expr: 'quantile_over_time(0.95, {service_name="game-worker"} |= "activity completed" | durationMs >= 0 | durationMs <= 86400000 | __error__="" | unwrap durationMs [$__auto]) by (activity)',
          legend: '{{activity}}',
        },
      ],
    }),
    curve({
      title: 'Worker technical failures by activity',
      description:
        'Estimated from delivered logs; export is best-effort. `activity failed` records: executions that threw, counting each retry. A refusal or hold is not a technical failure.',
      unit: 'short',
      store: 'logs',
      draw: 'bars',
      interval: '1m',
      queries: [
        {
          expr: 'sum by (activity) (count_over_time({service_name="game-worker"} |= "activity failed" [$__auto]))',
          legend: '{{activity}}',
        },
      ],
    }),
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
          expr: '{service_name=~"game-api|game-worker"} |= "model call refused for the supplier account" | line_format "{{__line__}}: {{.reason}}"',
        },
      ],
    }),
  ],
};
