import nodeModule, { createRequire } from 'node:module';

import { metrics, trace } from '@opentelemetry/api';
import { PgInstrumentation } from '@opentelemetry/instrumentation-pg';
import { UndiciInstrumentation } from '@opentelemetry/instrumentation-undici';
import type * as Observability from '@offscreen/observability';
import { expect, onTestFinished, test, vi } from 'vitest';
import { z } from 'zod';

import { stubExporters } from '../../test/fixtures/stub-exporters.js';
import { NodeSdkClient } from './node-sdk.client.js';
import type { TelemetryOptions } from './telemetry.types.js';

// Telemetry is process-global and this file has its own process. The first case is the only one
// that relies on the import hook and on the log pipeline; later ones reset the trace and metric
// globals first.
const ENDPOINT = 'http://collector.test:4317';

/** Starts the SDK with the import hook left out, over stubbed exporters. */
function setup(options: Partial<TelemetryOptions> = {}, ratio = 1) {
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

/** The built logger, loaded by Node's own loader, as in an application: what Vite resolves reaches no instrumentation. */
function loadObservability(): typeof Observability {
  const loaded: unknown = createRequire(import.meta.url)(
    '@offscreen/observability',
  );
  if (!hasLogger(loaded)) {
    throw new Error('the built package has no logger');
  }
  return loaded;
}

function hasLogger(value: unknown): value is typeof Observability {
  return typeof value === 'object' && value !== null && 'createLogger' in value;
}

/** The one span exported by a process started with these options. */
async function exportedSpan(options: Partial<TelemetryOptions>) {
  const { exported, telemetry } = setup({ traces: true, ...options });
  trace.getTracer('probe').startSpan('probe-span').end();
  await telemetry.shutdown();
  const [span] = exported.spans;
  if (span === undefined) {
    throw new Error('no span was exported');
  }
  return span;
}

test('OBS-8 a record written inside an active span carries its trace id, with Pino loaded after the start', async () => {
  stubExporters();
  const telemetry = new NodeSdkClient(
    { serviceName: 'probe', traces: true },
    ENDPOINT,
    1,
  ).start();
  const lines: Record<string, unknown>[] = [];
  const logger = loadObservability().createLogger(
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

  expect(lines[0]?.trace_id).toMatch(/^[0-9a-f]{32}$/);
  expect(lines[0]?.span_id).toMatch(/^[0-9a-f]{16}$/);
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
  setup();
  expect(register.mock.calls).toStrictEqual([]);

  setup({ esmHook: undefined });

  expect(register.mock.calls.map((call) => call[0])).toStrictEqual([
    '@opentelemetry/instrumentation/hook.mjs',
  ]);
});

test('OBS-62 the import hook prepares only the modules that the instrumentations of this start name', () => {
  const register = vi
    .spyOn(nodeModule, 'register')
    .mockImplementation(() => void 0);
  nodeModule.syncBuiltinESMExports();
  onTestFinished(() => {
    register.mockRestore();
    nodeModule.syncBuiltinESMExports();
  });

  setup({ esmHook: undefined });
  setup({ esmHook: undefined, traces: true, fetch: true, postgres: true });

  // The mock is typed by the two-argument form of `register`, so the options are read as the rest.
  expect(register.mock.calls.map((call) => call.slice(2))).toStrictEqual([
    [{ data: { include: ['pino'] } }],
    [{ data: { include: ['pino', 'pg', 'pg-pool'] } }],
  ]);
});

test('OBS-9 every span carries exactly the service name, a new instance id and the deployment', async () => {
  const first = await exportedSpan({ deployment: 'development' });

  const second = await exportedSpan({});

  const id = first.resource.attributes['service.instance.id'];
  expect(id).toMatch(/^[0-9a-f]{8}(-[0-9a-f]{4}){3}-[0-9a-f]{12}$/);
  expect(first.resource.attributes).toStrictEqual({
    'service.name': 'probe',
    'service.instance.id': id,
    'deployment.environment.name': 'development',
  });
  expect(Object.keys(second.resource.attributes).sort()).toStrictEqual([
    'service.instance.id',
    'service.name',
  ]);
  expect(second.resource.attributes['service.instance.id']).not.toBe(id);
});

test('OBS-10 without traces no tracer provider is registered and no span is recorded', () => {
  setup();

  const span = trace.getTracer('probe').startSpan('x');

  expect(span.isRecording()).toBe(false);
});

test('OBS-11 OBS-34 the admission rule and the listed attribute keys reach the span export', async () => {
  const { exported, telemetry } = setup({
    traces: true,
    admitSpan: (span) => span.name === 'admitted',
    spanAttributes: ['kept.key'],
  });
  const attributes = { 'kept.key': 1, 'other.key': 2 };
  trace.getTracer('probe').startSpan('admitted', { attributes }).end();
  trace.getTracer('probe').startSpan('refused', { attributes }).end();

  await telemetry.shutdown();

  expect(
    exported.spans.map((span) => [span.name, span.attributes]),
  ).toStrictEqual([['admitted', { 'kept.key': 1 }]]);
});

test('OBS-12 only the given fraction of new traces is recorded', () => {
  setup({ traces: true }, 0);

  const span = trace.getTracer('probe').startSpan('x');

  expect(span.isRecording()).toBe(false);
});

test('OBS-35 fetch spans are instrumented only with both traces and fetch', () => {
  const bound = vi.spyOn(UndiciInstrumentation.prototype, 'setTracerProvider');
  setup({ fetch: true });
  setup({ traces: true });
  expect(bound.mock.calls).toStrictEqual([]);

  setup({ traces: true, fetch: true });

  expect(bound.mock.calls.length).toBeGreaterThan(0);
});

test('OBS-15 OBS-46 pg is instrumented only with postgres, and then left without spans', () => {
  const bound = vi.spyOn(PgInstrumentation.prototype, 'setTracerProvider');
  setup({ traces: true });
  expect(bound.mock.calls).toStrictEqual([]);

  setup({ traces: true, postgres: true });

  const last = bound.mock.calls.at(-1)?.[0];
  expect(last?.getTracer('probe').startSpan('q').isRecording()).toBe(false);
});

test('OBS-14 shutdown returns the same promise on every call, also passed on by itself, and never rejects', async () => {
  const { telemetry } = setup();
  const { shutdown } = telemetry;

  const first = shutdown();
  const second = shutdown();

  expect(second).toBe(first);
  await expect(first).resolves.toBeUndefined();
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
  const client = new NodeSdkClient(
    Object.assign<TelemetryOptions, { spanAttributes: number }>(
      { serviceName: 's', traces: true, esmHook: false },
      { spanAttributes: 42 },
    ),
    ENDPOINT,
    1,
  );

  const telemetry = client.start();

  stderr.mockRestore();
  expect(written).toStrictEqual(['telemetry failed to start; export is off\n']);
  expect(trace.getTracer('probe').startSpan('x').isRecording()).toBe(false);
  await expect(telemetry.shutdown()).resolves.toBeUndefined();
});
