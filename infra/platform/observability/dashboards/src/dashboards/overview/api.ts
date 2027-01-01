// A row of the Overview dashboard. The requests of the API.
import { curve } from '../../builders/curve.ts';
import { records } from '../../builders/records.ts';
import type { Row } from '../../builders/page.ts';

export const api: Row = {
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
};
