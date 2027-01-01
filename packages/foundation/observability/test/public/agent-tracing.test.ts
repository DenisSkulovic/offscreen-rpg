import { trace } from '@opentelemetry/api';
import { expect, test, vi } from 'vitest';

import type { AgentTracing } from '../../src/agent-tracing/agent-tracing.types.js';
import { start } from '../agent-tracing-support.js';
import { step } from '../fixtures/agent-tracing.js';
import { stubExporters } from '../fixtures/stub-exporters.js';

// The factory is wiring, so it has no spec beside it: what it connects is proven here. What a
// real endpoint receives, or never answers, is in test/integration/agent-tracing.integration.ts.
const ENDPOINT = 'http://127.0.0.1:6006/v1/traces';

/** A started tracer over stubbed exporters. */
function setup(options: Parameters<typeof start>[1] = {}) {
  const { spans } = stubExporters();
  const { tracing, diagnostics } = start(ENDPOINT, options);
  if (tracing === undefined) {
    throw new Error('the tracer did not start');
  }
  return { tracing, diagnostics, spans };
}

function recordSteps(tracing: AgentTracing, count: number): void {
  for (let i = 0; i < count; i++) {
    tracing.record(step());
  }
}

function throwingDiagnostic(): never {
  throw new Error('callback fault');
}

test.each([{ absent: undefined }, { absent: '' }])(
  'OBS-22 with an endpoint and a key of "$absent", tracing stays off without a diagnostic',
  ({ absent }) => {
    const { tracing, diagnostics } = start(ENDPOINT, {
      endpoint: absent,
      apiKey: absent,
    });

    expect(tracing).toBeUndefined();
    expect(diagnostics).toStrictEqual([]);
  },
);

test.each([
  { fault: 'no key', options: { apiKey: undefined } },
  { fault: 'no endpoint', options: { endpoint: undefined } },
  {
    fault: 'http off loopback',
    options: { endpoint: 'http://10.1.2.3:6006/v1/traces' },
  },
  {
    fault: 'an ftp endpoint',
    options: { endpoint: 'ftp://127.0.0.1:6006/v1/traces' },
  },
  {
    fault: 'credentials in the endpoint',
    options: {
      endpoint: 'http://user:secret-canary@127.0.0.1:6006/v1/traces',
    },
  },
  {
    fault: 'a malformed endpoint',
    options: { endpoint: 'not a url secret-canary' },
  },
  {
    fault: 'a control character in the key',
    options: { apiKey: 'secret canary\nwith control' },
  },
  { fault: 'a key too long', options: { apiKey: 'x'.repeat(513) } },
])(
  'OBS-23 OBS-48 $fault is refused with one fixed code, which echoes no value',
  ({ options }) => {
    const { tracing, diagnostics } = start(ENDPOINT, options);

    expect(tracing).toBeUndefined();
    expect(diagnostics).toStrictEqual(['agent_tracing_config_invalid']);
  },
);

test.each([
  { variable: 'OTEL_EXPORTER_OTLP_HEADERS' },
  { variable: 'OTEL_EXPORTER_OTLP_TRACES_HEADERS' },
])(
  'OBS-23 headers in $variable of the process environment are refused',
  ({ variable }) => {
    vi.stubEnv(variable, 'authorization=Bearer leak');

    const { tracing, diagnostics } = start(ENDPOINT);

    expect(tracing).toBeUndefined();
    expect(diagnostics).toStrictEqual(['agent_tracing_config_invalid']);
  },
);

test.each([
  { endpoint: 'http://127.0.0.1:6006/v1/traces' },
  { endpoint: 'http://[::1]:6006/v1/traces' },
  { endpoint: 'http://localhost:6006/v1/traces' },
  { endpoint: 'https://traces.example.test/v1/traces' },
])('OBS-23 the endpoint $endpoint is accepted', async ({ endpoint }) => {
  const { tracing, diagnostics } = setup({ endpoint });

  await tracing.shutdown();

  expect(diagnostics).toStrictEqual([]);
});

test('OBS-24 the tracer is never the global provider', async () => {
  const { tracing } = setup();
  tracing.record(step());

  const span = trace.getTracer('probe').startSpan('x');

  expect(span.isRecording()).toBe(false);
  await tracing.shutdown();
});

test('OBS-25 an exported span carries the given service and project names, and is recorded with the given vocabulary', async () => {
  const { tracing, diagnostics, spans } = setup();
  tracing.record(step());

  await tracing.shutdown();

  expect(
    spans.map((span) => [span.name, span.resource.attributes]),
  ).toStrictEqual([
    [
      'demo.step',
      expect.objectContaining({
        'service.name': 'probe-worker',
        'openinference.project.name': 'probe-project',
      }),
    ],
  ]);
  expect(diagnostics).toStrictEqual([]);
});

test('OBS-77 two records of 121 spans each, made at once, are exported whole', async () => {
  const { tracing, diagnostics, spans } = setup();
  const children = Array.from({ length: 120 }, () => step());

  tracing.record({ ...step(), children });
  tracing.record({ ...step(), children });
  await tracing.shutdown();

  expect(spans).toHaveLength(242);
  expect(diagnostics).toStrictEqual([]);
});

test('OBS-31 at queue capacity new records are dropped and nothing blocks', async () => {
  const { tracing, spans } = setup();

  recordSteps(tracing, 2000);
  await tracing.shutdown();

  expect(spans.length).toBeGreaterThan(0);
  expect(spans.length).toBeLessThan(2000);
});

test('OBS-50 a throwing diagnostic callback changes nothing for a record or a shutdown', async () => {
  const { tracing } = setup({ onDiagnostic: throwingDiagnostic });

  tracing.record(step({ 'free.text': 'marker' }));

  await expect(tracing.shutdown()).resolves.toBeUndefined();
});

test('OBS-27 a throwing diagnostic callback changes nothing for a refused configuration', () => {
  const options = { apiKey: undefined, onDiagnostic: throwingDiagnostic };

  const { tracing } = start(ENDPOINT, options);

  expect(tracing).toBeUndefined();
});

test('OBS-24 OBS-25 every record is sampled, also when the environment turns process sampling off', async () => {
  vi.stubEnv('OTEL_TRACES_SAMPLER', 'always_off');
  const { tracing, spans } = setup();
  tracing.record(step());

  await tracing.shutdown();

  expect(spans).toHaveLength(1);
});
