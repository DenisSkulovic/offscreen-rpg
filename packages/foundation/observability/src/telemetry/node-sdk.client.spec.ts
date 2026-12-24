import assert from 'node:assert/strict';
import nodeModule, { createRequire } from 'node:module';
import { onTestFinished, test, vi } from 'vitest';
import { metrics, trace } from '@opentelemetry/api';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import { stubExporters } from '../../test/fixtures/stub-exporters.js';
import { z } from 'zod';
import { NodeSdkClient } from './node-sdk.client.js';
import type { TelemetryOptions } from './telemetry.types.js';
import type * as Observability from '@offscreen/observability';

// Telemetry is process-global and this file has its own process. The first case is the only one
// that relies on the import hook and on the log pipeline; later ones reset the trace and metric
// globals first.
const ENDPOINT = 'http://collector.test:4317';

/** Starts the SDK with the import hook left out, over stubbed exporters. */
function started(options: Partial<TelemetryOptions> = {}, ratio = 1) {
  trace.disable();
  metrics.disable();
  const exported = stubExporters();
  const telemetry = new NodeSdkClient(
    { serviceName: 'probe', esmHook: false, ...options },
    ENDPOINT,
    ratio,
  ).start();
  onTestFinished(async () => {
    await telemetry.shutdown();
  });
  return { exported, telemetry };
}

const hasLogger = (value: unknown): value is typeof Observability =>
  typeof value === 'object' && value !== null && 'createLogger' in value;

async function exportedSpan(options: Partial<TelemetryOptions>) {
  const { exported, telemetry } = started({ traces: true, ...options });
  trace.getTracer('probe').startSpan('probe-span').end();
  await telemetry.shutdown();
  const [span] = exported.spans;
  assert.ok(span);
  return span;
}

test('OBS-8 a record written inside an active span carries its trace id, with Pino loaded after the start', async () => {
  stubExporters();
  const telemetry = new NodeSdkClient(
    { serviceName: 'probe', traces: true },
    ENDPOINT,
    1,
  ).start();
  // By Node's own loader, as in an application: what Vite resolves reaches no instrumentation.
  const loaded: unknown = createRequire(import.meta.url)(
    '@offscreen/observability',
  );
  assert.ok(hasLogger(loaded));
  const lines: Record<string, unknown>[] = [];
  const logger = loaded.createLogger(
    { serviceName: 'probe' },
    {
      write: (line) => {
        lines.push(z.record(z.string(), z.unknown()).parse(JSON.parse(line)));
      },
    },
  );
  trace.getTracer('test').startActiveSpan('span', (span) => {
    logger.info('inside');
    span.end();
  });
  assert.match(String(lines[0]?.trace_id), /^[0-9a-f]{32}$/);
  assert.match(String(lines[0]?.span_id), /^[0-9a-f]{16}$/);
  await telemetry.shutdown();
});

test('OBS-8 the import hook is registered unless the host turns it off', () => {
  const register = vi
    .spyOn(nodeModule, 'register')
    .mockImplementation(() => void 0);
  nodeModule.syncBuiltinESMExports();
  onTestFinished(() => {
    register.mockRestore();
    nodeModule.syncBuiltinESMExports();
  });
  started();
  assert.equal(register.mock.calls.length, 0);
  started({ esmHook: undefined });
  assert.equal(register.mock.calls.length, 1);
  assert.equal(
    register.mock.calls[0]?.[0],
    '@opentelemetry/instrumentation/hook.mjs',
  );
});

test('OBS-9 every span carries exactly the service name, a new instance id and the deployment', async () => {
  const first = await exportedSpan({ deployment: 'development' });
  const second = await exportedSpan({});
  const id = first.resource.attributes['service.instance.id'];
  assert.match(String(id), /^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  assert.deepEqual(first.resource.attributes, {
    'service.name': 'probe',
    'service.instance.id': id,
    'deployment.environment.name': 'development',
  });
  assert.deepEqual(Object.keys(second.resource.attributes).sort(), [
    'service.instance.id',
    'service.name',
  ]);
  assert.notEqual(second.resource.attributes['service.instance.id'], id);
});

test('OBS-10 without traces no tracer provider is registered and no span is recorded', () => {
  started();
  assert.equal(trace.getTracer('probe').startSpan('x').isRecording(), false);
});

test('OBS-11 OBS-34 the admission rule and the listed attribute keys reach the span export', async () => {
  const { exported, telemetry } = started({
    traces: true,
    admitSpan: (span) => span.name === 'admitted',
    spanAttributes: ['kept.key'],
  });
  for (const name of ['admitted', 'refused']) {
    trace
      .getTracer('probe')
      .startSpan(name, { attributes: { 'kept.key': 1, 'other.key': 2 } })
      .end();
  }
  await telemetry.shutdown();
  assert.deepEqual(
    exported.spans.map((span) => [span.name, span.attributes]),
    [['admitted', { 'kept.key': 1 }]],
  );
});

test('OBS-12 only the given fraction of new traces is recorded', () => {
  started({ traces: true }, 0);
  assert.equal(trace.getTracer('probe').startSpan('x').isRecording(), false);
});

test('OBS-35 fetch spans are instrumented only with both traces and fetch', () => {
  const bound = vi.spyOn(UndiciInstrumentation.prototype, 'setTracerProvider');
  started({ fetch: true });
  started({ traces: true });
  const without = bound.mock.calls.length;
  started({ traces: true, fetch: true });
  assert.equal(without, 0);
  assert.ok(bound.mock.calls.length > 0);
});

test('OBS-15 pg is instrumented only with postgres, and then left without spans', () => {
  const bound = vi.spyOn(PgInstrumentation.prototype, 'setTracerProvider');
  started({ traces: true });
  assert.equal(bound.mock.calls.length, 0);
  started({ traces: true, postgres: true });
  const last = bound.mock.calls.at(-1)?.[0];
  assert.equal(last?.getTracer('probe').startSpan('q').isRecording(), false);
});

test('OBS-14 shutdown returns the same promise on every call, also passed on by itself, and never rejects', async () => {
  const { telemetry } = started();
  const { shutdown } = telemetry;
  const first = shutdown();
  assert.equal(shutdown(), first);
  await assert.doesNotReject(first);
});

test('OBS-13 telemetry that cannot start returns with export off, one fixed stderr line and no throw', async () => {
  trace.disable();
  metrics.disable();
  const written: string[] = [];
  const stderr = vi
    .spyOn(process.stderr, 'write')
    .mockImplementation((chunk) => {
      written.push(String(chunk));
      return true;
    });
  const telemetry = new NodeSdkClient(
    Object.assign<TelemetryOptions, { spanAttributes: number }>(
      { serviceName: 's', traces: true, esmHook: false },
      { spanAttributes: 42 },
    ),
    ENDPOINT,
    1,
  ).start();
  stderr.mockRestore();
  assert.deepEqual(written, ['telemetry failed to start; export is off\n']);
  assert.equal(trace.getTracer('probe').startSpan('x').isRecording(), false);
  await assert.doesNotReject(telemetry.shutdown());
});
