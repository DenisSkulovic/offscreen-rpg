// One application process for the export specification tests: starts telemetry with the
// options in argv[2], writes a log record, ends a span, shuts down and prints what was sent.
import { createRequire } from 'node:module';
import { startTelemetry } from '../dist/telemetry/telemetry.module.js';
import { grpcReceiver } from './otlp-receivers.mjs';

const options = JSON.parse(process.argv[2]);
const receiver = await grpcReceiver();
const telemetry = startTelemetry({
  serviceName: 'probe-service',
  enabled: true,
  endpoint: receiver.endpoint,
  ...options,
});
// Loaded after the start, as every application does.
const { createLogger } = await import('../dist/index.js');
createLogger(
  { serviceName: 'probe-service' },
  {
    write: () => {
      void 0;
    },
  },
).info({ outcome: 'ok' }, 'probe record');
const api = createRequire(
  createRequire(import.meta.url).resolve('@opentelemetry/sdk-node'),
)('@opentelemetry/api');
api.trace.getTracer('probe').startSpan('probe-span').end();
const recording = api.trace.getTracer('probe').startSpan('x').isRecording();
await telemetry.shutdown();
await receiver.close();
process.stdout.write(
  JSON.stringify({
    recording,
    logs: receiver.bodies('logs'),
    metrics: receiver.bodies('metrics'),
    traces: receiver.bodies('traces'),
  }),
);
