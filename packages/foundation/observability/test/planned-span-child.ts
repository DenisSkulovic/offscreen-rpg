// One application process for the planned-span specification test, run by Node itself. Without a
// plan in argv[2] it plans a span and makes a child of it; with one it makes another child and
// writes the span. It prints the plan and what it exported.
import { trace } from '@opentelemetry/api';
import { z } from 'zod';
import { createPlannedSpans } from '../dist/src/spans/planned-span.module.js';
import { startTelemetry } from '../dist/src/telemetry/telemetry.module.js';

const { endpoint, planned: given } = z
  .object({
    endpoint: z.string(),
    planned: z
      .object({
        traceId: z.string(),
        spanId: z.string(),
        startedAtMs: z.number(),
      })
      .optional(),
  })
  .parse(JSON.parse(process.argv[2] ?? ''));
const exported: object[] = [];
const telemetry = startTelemetry({
  serviceName: 'probe-service',
  enabled: true,
  endpoint,
  traces: true,
  admitSpan: (span) => {
    const { traceId, spanId } = span.spanContext();
    const parentSpanId = span.parentSpanContext?.spanId;
    exported.push({
      name: span.name,
      traceId,
      spanId,
      ...(parentSpanId !== undefined && { parentSpanId }),
    });
    return true;
  },
});

const spans = createPlannedSpans();
const planned = given ?? spans.plan('attempt-1');
spans.under(planned, () => {
  const name = given === undefined ? 'first child' : 'second child';
  trace.getTracer('probe').startSpan(name).end();
});
if (given !== undefined) {
  spans.write(planned, { scope: 'probe', name: 'planned span', failed: false });
}
await telemetry.shutdown();
process.stdout.write(JSON.stringify({ planned, spans: exported }));
