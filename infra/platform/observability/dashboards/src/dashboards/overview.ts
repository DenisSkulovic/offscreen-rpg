// The Overview dashboard: whether data arrives, and the requests, browsers, attempts and work of the three programs.
import { curve } from '../builders/curve.ts';
import { page, type Resource } from '../builders/page.ts';
import { records } from '../builders/records.ts';

export const overview = (): Resource =>
  page({
    name: 'overview',
    title: 'Offscreen | Overview',
    links: [
      { title: 'Runtime', url: '/d/offscreen-runtime' },
      { title: 'Telemetry', url: '/d/offscreen-telemetry' },
      { title: 'Explore', url: '/explore' },
    ],

    rows: [
      {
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
      },
      {
        title: 'HTTP | API request metrics',
        panels: [
          curve({
            title: 'API completed requests per second',
            description:
              "From the API's request duration histogram; export is best-effort. Responses that finished, whatever their status. No data is unknown, not zero.",
            unit: 'reqps',
            queries: [
              {
                expr: 'sum(rate(http_server_request_duration_seconds_count{service_name="game-api",offscreen_http_outcome="completed"}[$__rate_interval]))',
                legend: 'completed',
              },
            ],
          }),
          curve({
            title: 'API 5xx responses per second',
            description:
              "From the API's request duration histogram; export is best-effort. Completed responses with status 500 or higher; abandoned requests are not counted. No data can mean none or no telemetry: compare with completed requests.",
            unit: 'reqps',
            queries: [
              {
                expr: 'sum(rate(http_server_request_duration_seconds_count{service_name="game-api",offscreen_http_outcome="completed",http_response_status_code=~"5.."}[$__rate_interval]))',
                legend: '5xx',
              },
            ],
          }),
          curve({
            title: 'API duration of all completed responses p50 / p95',
            description:
              "From the API's request duration histogram; export is best-effort. Every completed response together, health probes and streams included, estimated from histogram buckets. A stream that completed counts its whole lifetime, so high values need not be slow requests. Abandoned requests are left out; anything above 10 s reads as 10 s.",
            unit: 's',
            queries: [
              {
                expr: 'histogram_quantile(0.5, sum by (le) (rate(http_server_request_duration_seconds_bucket{service_name="game-api",offscreen_http_outcome="completed"}[$__rate_interval])))',
                legend: 'p50',
              },
              {
                expr: 'histogram_quantile(0.95, sum by (le) (rate(http_server_request_duration_seconds_bucket{service_name="game-api",offscreen_http_outcome="completed"}[$__rate_interval])))',
                legend: 'p95',
              },
            ],
          }),
          curve({
            title: 'API aborted requests per second',
            description:
              "From the API's request duration histogram; export is best-effort. Responses that never finished, including streams the client closed, so a nonzero value is not by itself a fault. No data can mean none or no telemetry: compare with completed requests.",
            unit: 'reqps',
            queries: [
              {
                expr: 'sum(rate(http_server_request_duration_seconds_count{service_name="game-api",offscreen_http_outcome="aborted"}[$__rate_interval]))',
                legend: 'aborted',
              },
            ],
          }),
          curve({
            title: 'API requests per second by method and route',
            description:
              "From the API's request duration histogram; export is best-effort. Completed and aborted requests together. `unclassified` had no listed route: unmatched URLs and most early refusals. A route does not mean its controller ran.",
            unit: 'reqps',
            height: 10,
            queries: [
              {
                expr: 'label_replace(sum by (http_request_method, http_route) (rate(http_server_request_duration_seconds_count{service_name="game-api"}[$__rate_interval])), "http_route", "unclassified", "http_route", "")',
                legend: '{{http_request_method}} {{http_route}}',
              },
            ],
          }),
          curve({
            title: 'API response duration p95 by method and route',
            description:
              "From the API's request duration histogram; export is best-effort. Completed responses of named routes, estimated from histogram buckets. Health probes, the two event streams and unclassified requests are left out. Anything above 10 s reads as 10 s.",
            unit: 's',
            height: 10,
            queries: [
              {
                expr: 'histogram_quantile(0.95, sum by (le, http_request_method, http_route) (rate(http_server_request_duration_seconds_bucket{service_name="game-api",offscreen_http_outcome="completed",http_route!="",http_route!~"/healthz/live|/healthz/ready|/api/stories/:storyId/events|/api/dev/stories/:storyId/events"}[$__rate_interval])))',
                legend: '{{http_request_method}} {{http_route}}',
              },
            ],
          }),
          records({
            title: 'Recent API 5xx diagnostic records',
            description:
              'From delivered logs; export is best-effort. Terminal request records with status 500 or higher, and `request exception` records. One failure can appear as both, with the same request ID, so these are records, not a count of failures. An empty list does not mean none happened.',
            queries: [
              {
                expr: '{service_name="game-api"} |~ "request (completed|failed|aborted)" | status >= 500 | __error__="" | line_format "{{__line__}}: {{.status}} {{.method}} {{.route}} {{.requestId}}"',
              },
              {
                expr: '{service_name="game-api"} |= "request exception" | line_format "{{__line__}}: {{.status}} {{.code}} {{.requestId}}"',
              },
            ],
          }),
        ],
      },
      {
        title: 'HTTP | Web request metrics',
        panels: [
          curve({
            title: 'Web requests per second by method and route',
            description:
              "From the API's request duration histogram; export is best-effort. Responses that finished, whatever their status. No data is unknown, not zero.",
            unit: 'reqps',
            height: 10,
            queries: [
              {
                expr: 'label_replace(sum by (http_request_method, http_route) (rate(http_server_request_duration_seconds_count{service_name="game-web"}[$__rate_interval])), "http_route", "unclassified", "http_route", "")',
                legend: '{{http_request_method}} {{http_route}}',
              },
            ],
          }),
          curve({
            title: 'Web response duration p95 by route',
            description:
              "From Web's request duration histogram; export is best-effort. Requests that completed, whatever their status. No data is unknown, not zero.",
            unit: 's',
            height: 10,
            queries: [
              {
                expr: 'histogram_quantile(0.95, sum by (le, http_route) (rate(http_server_request_duration_seconds_bucket{service_name="game-web",offscreen_http_outcome="completed",http_route!="",http_route!~"/healthz/live|/healthz/ready"}[$__rate_interval])))',
                legend: '{{http_route}}',
              },
            ],
          }),
          curve({
            title: 'Web 5xx and aborted requests per second by route',
            description:
              "From the API's request duration histogram; export is best-effort. Responses that finished, whatever their status. No data is unknown, not zero.",
            unit: 'reqps',
            queries: [
              {
                expr: 'sum by (http_route) (rate(http_server_request_duration_seconds_count{service_name="game-web",offscreen_http_outcome="completed",http_response_status_code=~"5.."}[$__rate_interval]))',
                legend: '5xx {{http_route}}',
              },
              {
                expr: 'sum by (http_route) (rate(http_server_request_duration_seconds_count{service_name="game-web",offscreen_http_outcome="aborted"}[$__rate_interval]))',
                legend: 'aborted {{http_route}}',
              },
            ],
          }),
          records({
            title: 'Recent Web failure records',
            description:
              'From delivered logs; export is best-effort. Web request records with status 500 or higher or aborted, and browser error records, each with its route template, error class and reference: the reference a person quotes finds its record. An empty list does not mean none happened.',
            width: 12,
            height: 16,
            queries: [
              {
                expr: '{service_name="game-web"} |~ "request (failed|aborted)|browser error" | line_format "{{__line__}}: {{.status}} {{.method}} {{.route}} {{.errorClass}} {{.reference}}"',
              },
            ],
          }),
        ],
      },
      {
        title: 'Web | browser Core Web Vitals, p75 of real-user reports',
        panels: [
          curve({
            title: 'Largest contentful paint p75 by route',
            description:
              "From browsers' reports to Web; delivery is best-effort and a closed tab may send nothing. Good is at most 2.5 s (WEB-56). No data is unknown, not zero.",
            unit: 's',
            width: 8,
            queries: [
              {
                expr: 'histogram_quantile(0.75, sum by (le, http_route) (rate(offscreen_web_vitals_largest_contentful_paint_seconds_bucket{service_name="game-web"}[$__rate_interval])))',
                legend: '{{http_route}}',
              },
            ],
          }),
          curve({
            title: 'Interaction to next paint p75 by route',
            description:
              "From browsers' reports to Web; delivery is best-effort and a closed tab may send nothing. Good is at most 200 ms (WEB-56). No data is unknown, not zero.",
            unit: 's',
            width: 8,
            queries: [
              {
                expr: 'histogram_quantile(0.75, sum by (le, http_route) (rate(offscreen_web_vitals_interaction_to_next_paint_seconds_bucket{service_name="game-web"}[$__rate_interval])))',
                legend: '{{http_route}}',
              },
            ],
          }),
          curve({
            title: 'Cumulative layout shift p75 by route',
            description:
              "From browsers' reports to Web; delivery is best-effort and a closed tab may send nothing. Good is at most 0.1 (WEB-56). No data is unknown, not zero.",
            unit: 'none',
            width: 8,
            queries: [
              {
                expr: 'histogram_quantile(0.75, sum by (le, http_route) (rate(offscreen_web_vitals_cumulative_layout_shift_bucket{service_name="game-web"}[$__rate_interval])))',
                legend: '{{http_route}}',
              },
            ],
          }),
        ],
      },
      {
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
            title: 'Recent failed Storyteller attempts, and failed Activities',
            description:
              'Past events, not what is broken now. An attempt record names its story and attempt; its trace id opens the trace. An empty list does not mean nothing failed.',
            queries: [
              {
                expr: '{service_name="game-worker"} |= "story attempt ended" | outcome="failed" | line_format "{{.outcome}} {{.reason}} story {{.storyId}} attempt {{.attemptId}}"',
              },
              {
                expr: '{service_name="game-worker"} |= "activity failed" | line_format "{{.activity}} failed, unit {{.unitId}}"',
              },
            ],
          }),
        ],
      },
      {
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
      },
    ],
  });
