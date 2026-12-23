import { OTLPTraceExporter } from '@opentelemetry/exporter-trace-otlp-grpc';
import {
  BatchSpanProcessor,
  type SpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { withOnly } from './span.mapper.js';
import { BATCH, type TelemetryOptions } from './telemetry.types.js';

/**
 * Queues each ended span `admitSpan` accepts (a span it throws on is dropped), reduced to the
 * `spanAttributes` keys when they are given.
 */
export function spanExport(
  url: string,
  options: TelemetryOptions,
): SpanProcessor {
  const batch = new BatchSpanProcessor(
    new OTLPTraceExporter({ url, timeoutMillis: BATCH.exportTimeoutMillis }),
    BATCH,
  );
  const { admitSpan } = options;
  const keys = options.spanAttributes && new Set(options.spanAttributes);
  return {
    onStart: (span, parentContext) => {
      batch.onStart(span, parentContext);
    },
    onEnd(span) {
      let admitted: boolean;
      try {
        admitted = admitSpan ? admitSpan(span) : true;
      } catch {
        // Unreadable spans are not exported.
        admitted = false;
      }
      if (admitted) {
        batch.onEnd(keys ? withOnly(keys, span) : span);
      }
    },
    forceFlush: () => batch.forceFlush(),
    shutdown: () => batch.shutdown(),
  };
}
