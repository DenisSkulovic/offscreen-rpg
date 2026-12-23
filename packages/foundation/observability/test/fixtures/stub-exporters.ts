// Stands in for the OTLP exporters of the unit tests: what would be sent is kept, nothing is sent.
import { mock } from 'node:test';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-grpc';
import { OTLPMetricExporter } from '@opentelemetry/exporter-metrics-otlp-grpc';
import { OTLPTraceExporter as GrpcTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import { OTLPTraceExporter as HttpTraceExporter } from '@opentelemetry/exporter-trace-otlp-proto';
import type { ReadableSpan } from '@opentelemetry/sdk-trace-base';

type Done = (result: { code: number }) => void;

/**
 * Stubs every exporter. `spans` are the spans sent; `sends` counts the requests of all signals.
 * `answer(done)` finishes a request; by default it succeeds at once.
 */
export function stubExporters(
  answer: (done: Done) => void = (done) => {
    done({ code: 0 });
  },
) {
  const sent: { spans: ReadableSpan[]; sends: number } = {
    spans: [],
    sends: 0,
  };
  const send = (done: Done) => {
    sent.sends += 1;
    answer(done);
  };
  mock.method(
    OTLPLogExporter.prototype,
    'export',
    (_items: unknown, done: Done) => {
      send(done);
    },
  );
  mock.method(
    OTLPMetricExporter.prototype,
    'export',
    (_items: unknown, done: Done) => {
      send(done);
    },
  );
  for (const exporter of [
    GrpcTraceExporter.prototype,
    HttpTraceExporter.prototype,
  ]) {
    mock.method(exporter, 'export', (items: ReadableSpan[], done: Done) => {
      sent.spans.push(...items);
      send(done);
    });
  }
  for (const exporter of [
    OTLPLogExporter.prototype,
    OTLPMetricExporter.prototype,
    GrpcTraceExporter.prototype,
    HttpTraceExporter.prototype,
  ]) {
    mock.method(exporter, 'shutdown', () => Promise.resolve());
  }
  return sent;
}

/** Everything of these spans that an exporter would write out as text. */
export const textOf = (spans: readonly ReadableSpan[]) =>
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
