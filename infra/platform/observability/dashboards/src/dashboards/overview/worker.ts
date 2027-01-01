// A row of the Overview dashboard. The units of work of the Worker, by role and source.
import { curve } from '../../builders/curve.ts';
import type { Row } from '../../builders/page.ts';

export const worker: Row = {
  title: 'Worker | units by role and source',
  panels: [
    curve({
      title: 'Worker units in flight against the cap',
      description:
        'Per process: units running now, and the most it may run at once. No data is unknown, not zero.',
      unit: 'short',
      queries: [
        {
          expr: 'sum by (offscreen_worker_role, messaging_destination_name, instance) (offscreen_worker_unit_active{service_name="game-worker"})',
          legend:
            '{{offscreen_worker_role}} {{messaging_destination_name}} {{instance}} in flight',
        },
        {
          expr: 'max by (offscreen_worker_role, messaging_destination_name, instance) (offscreen_worker_unit_limit{service_name="game-worker"})',
          legend:
            '{{offscreen_worker_role}} {{messaging_destination_name}} {{instance}} cap',
        },
      ],
    }),
    curve({
      title: 'Worker units ended per second by outcome',
      description:
        'Completed, cancelled, retried, deferred or dead-lettered; a deferred unit only has to wait and is offered again, a dead-lettered one is not. Units the source could not run at all are counted apart. No data is unknown, not zero.',
      unit: 'ops',
      queries: [
        {
          expr: 'sum by (offscreen_worker_role, messaging_destination_name, offscreen_worker_outcome) (rate(messaging_process_duration_seconds_count{service_name="game-worker"}[$__rate_interval]))',
          legend:
            '{{offscreen_worker_role}} {{messaging_destination_name}} {{offscreen_worker_outcome}}',
        },
        {
          expr: 'sum by (offscreen_worker_role, messaging_destination_name, offscreen_worker_unit_kind) (rate(offscreen_worker_unit_unstarted_total{service_name="game-worker"}[$__rate_interval]))',
          legend:
            '{{offscreen_worker_role}} {{messaging_destination_name}} {{offscreen_worker_unit_kind}} could not run',
        },
      ],
    }),
    curve({
      title: 'Worker unit duration p95 by kind',
      description:
        'How long units ran, whatever their outcome. No data is unknown, not zero.',
      unit: 's',
      queries: [
        {
          expr: 'histogram_quantile(0.95, sum by (le, offscreen_worker_role, messaging_destination_name, offscreen_worker_unit_kind) (rate(messaging_process_duration_seconds_bucket{service_name="game-worker"}[$__rate_interval])))',
          legend:
            '{{offscreen_worker_role}} {{messaging_destination_name}} {{offscreen_worker_unit_kind}}',
        },
      ],
    }),
    curve({
      title: 'Worker unit wait before starting p95 by kind',
      description:
        'From being offered to starting, where the source reports it. No data is unknown, not zero.',
      unit: 's',
      queries: [
        {
          expr: 'histogram_quantile(0.95, sum by (le, offscreen_worker_role, messaging_destination_name, offscreen_worker_unit_kind) (rate(offscreen_worker_unit_wait_duration_seconds_bucket{service_name="game-worker"}[$__rate_interval])))',
          legend:
            '{{offscreen_worker_role}} {{messaging_destination_name}} {{offscreen_worker_unit_kind}}',
        },
      ],
    }),
    curve({
      title: 'Worker drains: duration and units stopped',
      description:
        'Per process, recorded once as it stops: from the shutdown signal until the source stopped, and the units the drain cut off. No data is unknown, not zero.',
      unit: 'short',
      queries: [
        {
          expr: 'max by (offscreen_worker_role, messaging_destination_name, instance) (offscreen_worker_drain_duration_seconds_sum{service_name="game-worker"} / offscreen_worker_drain_duration_seconds_count{service_name="game-worker"})',
          legend:
            '{{offscreen_worker_role}} {{messaging_destination_name}} {{instance}} drain seconds',
        },
        {
          expr: 'sum by (offscreen_worker_role, messaging_destination_name, instance) (offscreen_worker_drain_units_stopped_total{service_name="game-worker"})',
          legend:
            '{{offscreen_worker_role}} {{messaging_destination_name}} {{instance}} units stopped',
        },
      ],
    }),
  ],
};
