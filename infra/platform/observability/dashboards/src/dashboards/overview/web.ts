// A row of the Overview dashboard. The requests of Web.
import { curve } from '../../builders/curve.ts';
import { records } from '../../builders/records.ts';
import type { Row } from '../../builders/page.ts';

export const web: Row = {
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
};
