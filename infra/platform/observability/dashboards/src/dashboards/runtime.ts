// The Node runtime dashboard: event loop, heap and database pools of each process.
import { curve } from '../builders/curve.ts';
import type { Page } from '../builders/page.ts';

export const runtime: Page = {
  name: 'runtime',
  title: 'Offscreen | Node runtime',
  level: 'cause',
  variables: [
    {
      name: 'job',
      label: 'Job',
      values: 'label_values(nodejs_eventloop_utilization_ratio, job)',
    },
    {
      name: 'instance',
      label: 'Instance',
      values:
        'label_values(nodejs_eventloop_utilization_ratio{job=~"${job:regex}"}, instance)',
    },
  ],
  rows: [
    {
      panels: [
        curve({
          title: 'Event loop utilization',
          description:
            'Node runtime ratio, not CPU utilization. Missing or older than 60 seconds is absent.',
          unit: 'percentunit',
          queries: [
            {
              expr: 'max by (job, instance) (nodejs_eventloop_utilization_ratio{job=~"${job:regex}",instance=~"${instance:regex}"} and (time() - timestamp(nodejs_eventloop_utilization_ratio{job=~"${job:regex}",instance=~"${instance:regex}"}) < 60))',
              legend: '{{job}} / {{instance}}',
            },
          ],
        }),
        curve({
          title: 'Observed fresh heap used',
          description:
            'Sum of observed fresh heap spaces per process; partial data is not a full heap total or RSS.',
          unit: 'bytes',
          queries: [
            {
              expr: 'sum by (job, instance) (v8js_memory_heap_used_bytes{job=~"${job:regex}",instance=~"${instance:regex}"} and (time() - timestamp(v8js_memory_heap_used_bytes{job=~"${job:regex}",instance=~"${instance:regex}"}) < 60))',
              legend: '{{job}} / {{instance}}',
            },
          ],
        }),
        curve({
          title: 'Heap used by space',
          description: 'Individual fresh heap spaces, not a per-process total.',
          unit: 'bytes',
          width: 24,
          queries: [
            {
              expr: 'v8js_memory_heap_used_bytes{job=~"${job:regex}",instance=~"${instance:regex}"} and (time() - timestamp(v8js_memory_heap_used_bytes{job=~"${job:regex}",instance=~"${instance:regex}"}) < 60)',
              legend: '{{job}} / {{instance}} / {{v8js_heap_space_name}}',
            },
          ],
        }),
      ],
    },
    {
      title:
        "Database connection pools | each process's own pool, not the server",
      panels: [
        curve({
          title: 'Pool entries idle and not idle',
          description:
            'Used means not idle, which includes connections still opening; it does not mean SQL is running. Missing or older than 60 seconds is absent.',
          unit: 'short',
          min: 0,
          decimals: 0,
          queries: [
            {
              expr: 'db_client_connection_count{job=~"${job:regex}",instance=~"${instance:regex}"} and (time() - timestamp(db_client_connection_count{job=~"${job:regex}",instance=~"${instance:regex}"}) < 60)',
              legend:
                '{{job}} / {{instance}} / {{db_client_connection_pool_name}} / {{db_client_connection_state}}',
            },
          ],
        }),
        curve({
          title: 'Pool connection limit',
          description:
            'Configured maximum of each pool. Missing or older than 60 seconds is absent.',
          unit: 'short',
          min: 0,
          decimals: 0,
          queries: [
            {
              expr: 'db_client_connection_limit{job=~"${job:regex}",instance=~"${instance:regex}"} and (time() - timestamp(db_client_connection_limit{job=~"${job:regex}",instance=~"${instance:regex}"}) < 60)',
              legend:
                '{{job}} / {{instance}} / {{db_client_connection_pool_name}}',
            },
          ],
        }),
        curve({
          title: 'Non-idle pool utilization',
          description:
            "Not idle entries as a share of the same pool's limit. Missing or older than 60 seconds is absent.",
          unit: 'percent',
          min: 0,
          max: 100,
          queries: [
            {
              expr: '100 * (db_client_connection_count{job=~"${job:regex}",instance=~"${instance:regex}",db_client_connection_state="used"} and (time() - timestamp(db_client_connection_count{job=~"${job:regex}",instance=~"${instance:regex}",db_client_connection_state="used"}) < 60)) / ignoring (db_client_connection_state) (db_client_connection_limit{job=~"${job:regex}",instance=~"${instance:regex}"} and (time() - timestamp(db_client_connection_limit{job=~"${job:regex}",instance=~"${instance:regex}"}) < 60))',
              legend:
                '{{job}} / {{instance}} / {{db_client_connection_pool_name}}',
            },
          ],
        }),
        curve({
          title: 'Requests waiting for a pool connection',
          description:
            'Callers waiting at the moment of the reading; a wait between two readings is not seen. Missing or older than 60 seconds is absent.',
          unit: 'short',
          min: 0,
          decimals: 0,
          queries: [
            {
              expr: 'db_client_connection_pending_requests{job=~"${job:regex}",instance=~"${instance:regex}"} and (time() - timestamp(db_client_connection_pending_requests{job=~"${job:regex}",instance=~"${instance:regex}"}) < 60)',
              legend:
                '{{job}} / {{instance}} / {{db_client_connection_pool_name}}',
            },
          ],
        }),
      ],
    },
  ],
};
