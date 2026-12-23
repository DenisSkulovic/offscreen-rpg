import assert from 'node:assert/strict';
import { test } from 'node:test';
import { trace } from '@opentelemetry/api';
import { step, VOCABULARY } from '../../test/fixtures/agent-tracing.js';
import { stubExporters } from '../../test/fixtures/stub-exporters.js';
import { startAgentTracing } from './agent-tracing.module.js';
import type {
  AgentTracingDiagnostic,
  StartAgentTracingOptions,
} from './agent-tracing.types.js';

// What a real endpoint receives, or never answers, is in test/integration/agent-tracing.integration.mjs.
const ENDPOINT = 'http://127.0.0.1:6006/v1/traces';

/** A tracer of the demo vocabulary, and the diagnostics it reported. */
function start(options: Partial<StartAgentTracingOptions> = {}) {
  const diagnostics: AgentTracingDiagnostic[] = [];
  const tracing = startAgentTracing({
    endpoint: ENDPOINT,
    apiKey: 'test-key-canary',
    serviceName: 'probe-worker',
    projectName: 'probe-project',
    vocabulary: VOCABULARY,
    onDiagnostic: (code) => diagnostics.push(code),
    ...options,
  });
  return { tracing, diagnostics };
}

test('OBS-22 without an endpoint and a key, tracing stays off without a diagnostic', () => {
  for (const absent of [undefined, '']) {
    const { tracing, diagnostics } = start({
      endpoint: absent,
      apiKey: absent,
    });
    assert.equal(tracing, undefined);
    assert.deepEqual(diagnostics, []);
  }
});

test('OBS-23 partial, insecure, malformed or ambiently extended configuration is refused without echoing values', () => {
  const cases: Partial<StartAgentTracingOptions>[] = [
    { apiKey: undefined },
    { endpoint: undefined },
    { endpoint: 'http://10.1.2.3:6006/v1/traces' },
    { endpoint: 'ftp://127.0.0.1:6006/v1/traces' },
    { endpoint: 'http://user:secret-canary@127.0.0.1:6006/v1/traces' },
    { endpoint: 'not a url secret-canary' },
    { apiKey: 'secret canary\nwith control' },
    { apiKey: 'x'.repeat(513) },
  ];
  for (const options of cases) {
    const { tracing, diagnostics } = start(options);
    assert.equal(tracing, undefined, JSON.stringify(options));
    // The diagnostic is one fixed code, so it can carry no configured value.
    assert.deepEqual(diagnostics, ['agent_tracing_config_invalid']);
  }
  for (const variable of [
    'OTEL_EXPORTER_OTLP_HEADERS',
    'OTEL_EXPORTER_OTLP_TRACES_HEADERS',
  ]) {
    process.env[variable] = 'authorization=Bearer leak';
    try {
      const { tracing, diagnostics } = start();
      assert.equal(tracing, undefined);
      assert.deepEqual(diagnostics, ['agent_tracing_config_invalid']);
    } finally {
      delete process.env.OTEL_EXPORTER_OTLP_HEADERS;
      delete process.env.OTEL_EXPORTER_OTLP_TRACES_HEADERS;
    }
  }
});

test('OBS-23 a loopback http endpoint or an https endpoint is accepted', async () => {
  stubExporters();
  for (const endpoint of [
    'http://127.0.0.1:6006/v1/traces',
    'http://[::1]:6006/v1/traces',
    'http://localhost:6006/v1/traces',
    'https://traces.example.test/v1/traces',
  ]) {
    const { tracing, diagnostics } = start({ endpoint });
    assert.ok(tracing, endpoint);
    assert.deepEqual(diagnostics, []);
    await tracing.shutdown();
  }
});

test('OBS-24 the tracer is never the global provider', async () => {
  stubExporters();
  const { tracing } = start();
  assert.ok(tracing);
  tracing.record(step());
  assert.equal(trace.getTracer('probe').startSpan('x').isRecording(), false);
  await tracing.shutdown();
});

test('OBS-25 an exported span carries the given service and project names, and is recorded with the given vocabulary', async () => {
  const { spans } = stubExporters();
  const { tracing, diagnostics } = start();
  assert.ok(tracing);
  tracing.record(step());
  await tracing.shutdown();
  const [span] = spans;
  assert.ok(span);
  assert.equal(span.name, 'demo.step');
  assert.equal(span.resource.attributes['service.name'], 'probe-worker');
  assert.equal(
    span.resource.attributes['openinference.project.name'],
    'probe-project',
  );
  assert.deepEqual(diagnostics, []);
});

test('OBS-31 at queue capacity new records are dropped and nothing blocks', async () => {
  const { spans } = stubExporters();
  const { tracing } = start();
  assert.ok(tracing);
  for (let i = 0; i < 200; i++) {
    tracing.record(step());
  }
  await tracing.shutdown();
  assert.ok(spans.length > 0 && spans.length < 200, 'every record was queued');
});

test('OBS-27 a throwing diagnostic callback changes nothing', async () => {
  stubExporters();
  const { tracing } = start({
    onDiagnostic: () => {
      throw new Error('callback fault');
    },
  });
  assert.ok(tracing);
  assert.doesNotThrow(() => {
    tracing.record(step({ 'free.text': 'marker' }));
  });
  await assert.doesNotReject(tracing.shutdown());
  assert.equal(
    startAgentTracing({
      endpoint: ENDPOINT,
      serviceName: 's',
      projectName: 'p',
      vocabulary: VOCABULARY,
      onDiagnostic: () => {
        throw new Error('callback fault');
      },
    }),
    undefined,
  );
});
