import assert from 'node:assert/strict';
import http from 'node:http';
import { context, trace } from '@opentelemetry/api';
import { test } from 'vitest';
import { startTelemetry } from '../../src/telemetry/telemetry.module.js';
import { close, grpcReceiver, listen } from '../otlp-receivers.js';

// Own process (Vitest starts one for each file): telemetry is process-global.

test('OBS-35 a fetch is a client span under the active span, and the request carries its trace context', async () => {
  const seen: unknown[] = [];
  const server = http.createServer((request, response) => {
    seen.push(request.headers.traceparent);
    response.end('ok');
  });
  const origin = await listen(server);
  const receiver = await grpcReceiver();
  const telemetry = startTelemetry({
    serviceName: 'probe',
    enabled: true,
    endpoint: receiver.endpoint,
    traces: true,
    fetch: true,
  });

  const parent = trace.getTracer('probe').startSpan('parent-span');
  await context.with(trace.setSpan(context.active(), parent), async () => {
    const response = await fetch(`${origin}/probe-path`);
    await response.text();
  });
  parent.end();
  await telemetry.shutdown();
  await receiver.close();
  await close(server);

  const [, traceId, spanId = ''] = String(seen[0]).split('-');
  assert.equal(traceId, parent.spanContext().traceId);
  assert.notEqual(spanId, parent.spanContext().spanId);
  // No client metric: its attributes name the peer.
  assert.doesNotMatch(
    receiver.bodies('metrics'),
    /http\.client\.request\.duration/,
  );
  const sent = receiver.bodies('traces');
  assert.match(sent, /parent-span/);
  // The client span is named by its method alone (protobuf field 5, length 3).
  assert.ok(sent.includes('*\u0003GET'));
  // The span id is raw bytes: search for them as text, never as a pattern.
  assert.ok(sent.includes(Buffer.from(spanId, 'hex').toString('latin1')));
});
