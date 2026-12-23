// Stands in for the OTLP exporters of the unit tests: what would be sent is kept, nothing is sent.
import { mock } from 'node:test';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-grpc';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import { OTLPTraceExporter as GrpcTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { OTLPTraceExporter as HttpTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';

const SUCCESS = { code: 0 };

/**
 * Stubs every exporter. `spans` are the spans sent; `sends` counts the requests of all signals.
 * `answer(done)` finishes a request; by default it succeeds at once.
 */
export function stubExporters(answer = (done) => done(SUCCESS)) {
  const spans = [];
  const sent = { spans, sends: 0 };
  const stub = (exporter, keep) => {
    mock.method(exporter.prototype, 'export', (items, done) => {
      sent.sends += 1;
      keep(items);
      answer(done);
    });
    mock.method(exporter.prototype, 'shutdown', () => Promise.resolve());
  };
  const ignore = () => void 0;
  stub(OTLPLogExporter, ignore);
  stub(OTLPMetricExporter, ignore);
  for (const exporter of [GrpcTraceExporter, HttpTraceExporter])
    stub(exporter, (items) => spans.push(...items));
  return sent;
}

/** Everything of these spans that an exporter would write out as text. */
export const textOf = (spans) =>
  JSON.stringify(
    spans.map((span) => ({
      ...span.spanContext(),
      name: span.name,
      attributes: span.attributes,
      events: span.events,
      links: span.links,
      status: span.status,
      resource: span.resource.attributes,
    })),
  );
