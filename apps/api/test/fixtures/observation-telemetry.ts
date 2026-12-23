// The real telemetry startup, for its tracer, context manager and W3C propagator. Importing this
// starts it for the spec's process; a logger carries trace IDs only if it is imported afterwards.
// No span is admitted to the export queue, so nothing is ever
// sent; `ended` holds what the application handed to it.
import {
  startTelemetry,
  type ReadableSpan,
} from '@offscreen/observability/startup';

export const ended: ReadableSpan[] = [];

startTelemetry({
  serviceName: 'game-api',
  enabled: true,
  endpoint: 'http://127.0.0.1:9',
  deployment: 'development',
  traces: true,
  sampleRatio: 1,
  admitSpan: (span) => {
    ended.push(span);
    return false;
  },
});
// Never shut down: a flush would only wait for a Collector that no unit test has.

export function lastEnded(): ReadableSpan {
  const span = ended.at(-1);
  if (!span) {
    throw new Error('no span has ended');
  }
  return span;
}
