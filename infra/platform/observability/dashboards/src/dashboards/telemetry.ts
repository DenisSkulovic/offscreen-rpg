// The Telemetry dashboard: what the Collector received, dropped and exported, and whether each store answers.
import { curve } from '../builders/curve.ts';
import { page, type Resource } from '../builders/page.ts';

export const telemetry = (): Resource =>
  page({
    name: 'telemetry',
    title: 'Offscreen | Telemetry',
    links: [
      { title: 'Overview', url: '/d/offscreen-overview' },
      { title: 'Runtime', url: '/d/offscreen-runtime' },
      { title: 'Explore', url: '/explore' },
    ],

    rows: [
      {
        panels: [
          curve({
            title: 'Log records/s: received, dropped, exported',
            description:
              'Collector counters at each stage. Dropped by admission: undeclared producer, deployment, name or key (OBG-3, OBG-4). Refused: the Collector memory limit. Export failed: the backend refused, the retries ended or the queue was full.',
            unit: 'ops',
            queries: [
              {
                expr: 'sum(rate(otelcol_receiver_accepted_log_records{job="collector"}[$__rate_interval]))',
                legend: 'Received',
              },
              {
                expr: 'sum(rate(otelcol_receiver_refused_log_records{job="collector"}[$__rate_interval]))',
                legend: 'Refused',
              },
              {
                expr: 'sum(rate(otelcol_processor_filter_logs_filtered{job="collector",filter="filter/admission"}[$__rate_interval]))',
                legend: 'Dropped by admission',
              },
              {
                expr: 'sum(rate(otelcol_exporter_sent_log_records{job="collector"}[$__rate_interval]))',
                legend: 'Exported',
              },
              {
                expr: 'sum(rate(otelcol_exporter_send_failed_log_records{job="collector"}[$__rate_interval])) + sum(rate(otelcol_exporter_enqueue_failed_log_records{job="collector"}[$__rate_interval]))',
                legend: 'Export failed',
              },
            ],
          }),
          curve({
            title: 'Metric points/s: received, dropped, exported',
            description:
              'Collector counters at each stage. Dropped by admission: undeclared producer, deployment, name or key (OBG-3, OBG-4). Refused: the Collector memory limit. Export failed: the backend refused, the retries ended or the queue was full.',
            unit: 'ops',
            queries: [
              {
                expr: 'sum(rate(otelcol_receiver_accepted_metric_points{job="collector"}[$__rate_interval]))',
                legend: 'Received',
              },
              {
                expr: 'sum(rate(otelcol_receiver_refused_metric_points{job="collector"}[$__rate_interval]))',
                legend: 'Refused',
              },
              {
                expr: 'sum(rate(otelcol_processor_filter_datapoints_filtered{job="collector",filter="filter/admission"}[$__rate_interval]))',
                legend: 'Dropped by admission',
              },
              {
                expr: 'sum(rate(otelcol_exporter_sent_metric_points{job="collector"}[$__rate_interval]))',
                legend: 'Exported',
              },
              {
                expr: 'sum(rate(otelcol_exporter_send_failed_metric_points{job="collector"}[$__rate_interval])) + sum(rate(otelcol_exporter_enqueue_failed_metric_points{job="collector"}[$__rate_interval]))',
                legend: 'Export failed',
              },
            ],
          }),
          curve({
            title: 'Spans/s: received, dropped, exported',
            description:
              'Collector counters at each stage. Dropped by admission: undeclared producer, deployment, name or key (OBG-3, OBG-4). Refused: the Collector memory limit. Export failed: the backend refused, the retries ended or the queue was full.',
            unit: 'ops',
            queries: [
              {
                expr: 'sum(rate(otelcol_receiver_accepted_spans{job="collector"}[$__rate_interval]))',
                legend: 'Received',
              },
              {
                expr: 'sum(rate(otelcol_receiver_refused_spans{job="collector"}[$__rate_interval]))',
                legend: 'Refused',
              },
              {
                expr: 'sum(rate(otelcol_processor_filter_spans_filtered{job="collector",filter="filter/admission"}[$__rate_interval]))',
                legend: 'Dropped by admission',
              },
              {
                expr: 'sum(rate(otelcol_exporter_sent_spans{job="collector"}[$__rate_interval]))',
                legend: 'Exported',
              },
              {
                expr: 'sum(rate(otelcol_exporter_send_failed_spans{job="collector"}[$__rate_interval])) + sum(rate(otelcol_exporter_enqueue_failed_spans{job="collector"}[$__rate_interval]))',
                legend: 'Export failed',
              },
            ],
          }),
          curve({
            title: 'Backend scrape success',
            description:
              '1 when Prometheus scraped the member last time; a gap is no data.',
            unit: 'none',
            min: 0,
            max: 1,
            queries: [
              {
                expr: 'up{job=~"collector|prometheus|loki|tempo"}',
                legend: '{{job}}',
              },
            ],
          }),
        ],
      },
    ],
  });
