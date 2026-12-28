// One application process for the export specification tests, run by Node itself: starts telemetry
// with the options in argv[2], writes a log record, ends a span, shuts down and prints whether spans
// are recorded.
import { trace } from '@opentelemetry/api';
import { z } from 'zod';
import { startTelemetry } from '../dist/src/telemetry/telemetry.module.js';

const options = z
  .object({ endpoint: z.string(), deployment: z.string().optional() })
  .parse(JSON.parse(process.argv[2] ?? ''));
const telemetry = startTelemetry({
  serviceName: 'probe-service',
  enabled: true,
  ...options,
});
// Loaded after the start, as every application does.
const { createLogger } = await import('../dist/src/index.js');
createLogger(
  { serviceName: 'probe-service' },
  {
    write: () => {
      void 0;
    },
  },
).info(
  {
    outcome: 'ok',
    err: new TypeError('PRIVATE-MESSAGE'),
    long: 'v'.repeat(100_000),
  },
  'probe record',
);
trace.getTracer('probe').startSpan('probe-span').end();
const recording = trace.getTracer('probe').startSpan('x').isRecording();
await telemetry.shutdown();
process.stdout.write(JSON.stringify({ recording }));
