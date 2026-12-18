import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';
import { startTelemetry } from '../../dist/startup.js';
import { grpcReceiver } from '../otlp-receivers.mjs';

// Own process (node --test runs each file separately): telemetry is process-global.
const sdkRequire = createRequire(
  createRequire(import.meta.url).resolve('@opentelemetry/sdk-node'),
);
const { context, trace } = sdkRequire('@opentelemetry/api');

test('OBS-34 a reduced span keeps its trace and parent span identity', async () => {
  const receiver = await grpcReceiver();
  const telemetry = startTelemetry({
    serviceName: 'probe',
    enabled: true,
    endpoint: receiver.endpoint,
    traces: true,
    spanAttributes: ['kept.key'],
  });
  const tracer = trace.getTracer('probe');
  const parent = tracer.startSpan('parent-span');
  const child = tracer.startSpan(
    'child-span',
    {},
    trace.setSpan(context.active(), parent),
  );
  child.end();
  parent.end();
  await telemetry.shutdown();
  await receiver.close();

  // The parent's id is in the parent span itself and in the child's parent field: raw bytes, searched as text.
  const parentId = Buffer.from(parent.spanContext().spanId, 'hex').toString(
    'latin1',
  );
  assert.ok(receiver.bodies('traces').split(parentId).length - 1 >= 2);
});
