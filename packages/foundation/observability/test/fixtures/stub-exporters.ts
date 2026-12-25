// Stands in for the OTLP exporters of the unit tests: what would be sent is kept, nothing is sent.
import { vi } from 'vitest';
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
  vi.spyOn(OTLPLogExporter.prototype, 'export').mockImplementation(
    (_items: unknown, done: Done) => {
      send(done);
    },
  );
  vi.spyOn(OTLPMetricExporter.prototype, 'export').mockImplementation(
    (_items: unknown, done: Done) => {
      send(done);
    },
  );
  for (const exporter of [
    GrpcTraceExporter.prototype,
    HttpTraceExporter.prototype,
  ]) {
    vi.spyOn(exporter, 'export').mockImplementation(
      (items: ReadableSpan[], done: Done) => {
        sent.spans.push(...items);
        send(done);
      },
    );
  }
  for (const exporter of [
    OTLPLogExporter.prototype,
    OTLPMetricExporter.prototype,
    GrpcTraceExporter.prototype,
    HttpTraceExporter.prototype,
  ]) {
    vi.spyOn(exporter, 'shutdown').mockImplementation(() => Promise.resolve());
  }
  return sent;
}

/** Everything of these spans that an exporter would write out as text. */
export function textOf(spans: readonly ReadableSpan[]): string {
  return JSON.stringify(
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
}
