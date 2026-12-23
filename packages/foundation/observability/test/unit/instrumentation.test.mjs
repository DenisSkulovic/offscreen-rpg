import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { startTelemetry } from '../../dist/telemetry/telemetry.module.js';
import { stubExporters } from '../stub-exporters.mjs';

// Own process (node --test runs each file separately): the ESM import hook is process-global.
test('OBS-8 a record written inside an active span carries its trace id, with Pino loaded after the start', async () => {
  const sdkRequire = createRequire(
    createRequire(import.meta.url).resolve('@opentelemetry/sdk-node'),
  );
  const { trace } = sdkRequire('@opentelemetry/api');
  stubExporters();
  const telemetry = startTelemetry({
    serviceName: 'probe',
    enabled: true,
    endpoint: 'http://collector.test:4317',
    traces: true,
    sampleRatio: 1,
  });
  const { createLogger } = await import('../../dist/index.js');
  const lines = [];
  const logger = createLogger(
    { serviceName: 'probe' },
    { write: (line) => lines.push(JSON.parse(line)) },
  );
  trace.getTracer('test').startActiveSpan('span', (span) => {
    logger.info('inside');
    span.end();
  });
  assert.match(lines[0].trace_id, /^[0-9a-f]{32}$/);
  await telemetry.shutdown();
});
