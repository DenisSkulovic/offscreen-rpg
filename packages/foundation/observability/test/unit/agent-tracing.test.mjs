import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { trace } from '@opentelemetry/api';
import { start, step } from '../agent-tracing-support.mjs';
import { stubExporters, textOf } from '../stub-exporters.mjs';

// What a real endpoint receives, or never answers, is in test/integration/agent-tracing.integration.mjs.
const ENDPOINT = 'http://127.0.0.1:6006/v1/traces';

test('OBS-22 without an endpoint and a key, tracing stays off without a diagnostic', () => {
  const { tracing, diagnostics } = start(undefined, { apiKey: undefined });
  assert.equal(tracing, undefined);
  assert.deepEqual(diagnostics, []);
});

test('OBS-23 partial, insecure, malformed or ambiently extended configuration is refused without echoing values', () => {
  const cases = [
    { endpoint: 'http://127.0.0.1:6006/v1/traces', apiKey: undefined },
    { endpoint: undefined },
    { endpoint: 'http://10.1.2.3:6006/v1/traces' },
    { endpoint: 'ftp://127.0.0.1:6006/v1/traces' },
    { endpoint: 'http://user:secret-canary@127.0.0.1:6006/v1/traces' },
    { endpoint: 'not a url secret-canary' },
    { apiKey: 'secret canary\nwith control' },
    { apiKey: 'x'.repeat(513) },
  ];
  for (const options of cases) {
    const { tracing, diagnostics } = start(
      'http://127.0.0.1:6006/v1/traces',
      options,
    );
    assert.equal(tracing, undefined, JSON.stringify(options));
    assert.deepEqual(diagnostics, ['agent_tracing_config_invalid']);
  }
  for (const variable of [
    'OTEL_EXPORTER_OTLP_HEADERS',
    'OTEL_EXPORTER_OTLP_TRACES_HEADERS',
  ]) {
    process.env[variable] = 'authorization=Bearer leak';
    try {
      const { tracing, diagnostics } = start('http://127.0.0.1:6006/v1/traces');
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
    const { tracing, diagnostics } = start(endpoint);
    assert.notEqual(tracing, undefined, endpoint);
    assert.deepEqual(diagnostics, []);
    await tracing.shutdown();
  }
});

test('OBS-24 the tracer is never the global provider', async () => {
  stubExporters();
  const { tracing } = start(ENDPOINT);
  tracing.record(step());
  assert.equal(trace.getTracer('probe').startSpan('x').isRecording(), false);
  await tracing.shutdown();
});

test('OBS-25 a declared record is exported with the resource, kind, attributes and an error status without message', async () => {
  const { spans } = stubExporters();
  const { tracing, diagnostics } = start(ENDPOINT);
  const attemptId = randomUUID();
  tracing.record(step({ 'session.id': attemptId }, { failed: true }));
  await tracing.shutdown();
  assert.equal(spans.length, 1);
  const [span] = spans;
  assert.equal(span.name, 'demo.step');
  assert.deepEqual(span.status, { code: 2 });
  assert.deepEqual(span.attributes, {
    'openinference.span.kind': 'LLM',
    'session.id': attemptId,
    'demo.outcome': 'ok',
    'demo.count': 3,
    'demo.cost': '0.0125',
  });
  assert.equal(span.resource.attributes['service.name'], 'probe-worker');
  assert.equal(
    span.resource.attributes['openinference.project.name'],
    'probe-project',
  );
  assert.deepEqual(diagnostics, []);
});

test('OBS-26 OBS-27 a record with anything undeclared or unaccepted is dropped whole, and reported once', async () => {
  const { spans } = stubExporters();
  const { tracing, diagnostics } = start(ENDPOINT);
  const kept = randomUUID();
  const dropped = [
    step({}, { name: 'demo.unknown' }),
    step({ 'free.text': 'marker' }),
    step({ 'demo.count': 101 }),
    step({ 'demo.count': 1.5 }),
    step({ 'demo.outcome': 'marker outcome' }),
    step({ 'demo.cost': '1e5' }),
    step({ 'demo.cost': 0.5 }),
    step({ 'session.id': 'not-a-uuid-marker' }),
    {
      ...step(),
      name: 'demo.other',
      attributes: { 'session.id': randomUUID(), 'demo.outcome': 'ok' },
    },
  ];
  const droppedIds = dropped.map((record) => record.attributes['session.id']);
  for (const record of dropped) {
    tracing.record(record);
  }
  tracing.record(step({ 'session.id': kept, 'demo.cost': undefined }));
  await tracing.shutdown();

  const body = textOf(spans);
  assert.ok(body.includes(kept));
  for (const marker of ['marker', 'demo.unknown', 'free.text', ...droppedIds]) {
    assert.equal(body.includes(marker), false, `${marker} was exported`);
  }
  assert.deepEqual(diagnostics, ['agent_tracing_span_rejected']);
});

test('OBS-27 record never throws, also on malformed input and after shutdown', async () => {
  stubExporters();
  const { tracing } = start(ENDPOINT);
  for (const record of [
    undefined,
    null,
    {},
    step({}, { startedAtMs: Number.NaN }),
    step({}, { attributes: null }),
  ]) {
    assert.doesNotThrow(() => tracing.record(record));
  }
  await tracing.shutdown();
  assert.doesNotThrow(() => tracing.record(step()));
});

test('OBS-28 shutdown resolves once and reports a failed export', async () => {
  stubExporters((done) => done({ code: 1 }));
  const { tracing, diagnostics } = start(ENDPOINT);
  tracing.record(step());
  const first = tracing.shutdown();
  assert.equal(tracing.shutdown(), first);
  await first;
  assert.deepEqual(diagnostics, ['agent_tracing_shutdown_failed']);
});

test('OBS-31 at queue capacity new records are dropped and nothing blocks', async () => {
  const { spans } = stubExporters();
  const { tracing } = start(ENDPOINT);
  for (let i = 0; i < 200; i++) {
    tracing.record(step());
  }
  await tracing.shutdown();
  assert.ok(spans.length > 0 && spans.length < 200, 'every record was queued');
});

test('OBS-27 record never throws when the span cannot be recorded, and a throwing diagnostic callback changes nothing', async () => {
  stubExporters();
  const { tracing } = start(ENDPOINT, {
    onDiagnostic: () => {
      throw new Error('callback fault');
    },
  });
  const unrecordable = step();
  Object.defineProperty(unrecordable, 'failed', {
    get: () => {
      throw new Error('unreadable record');
    },
  });
  assert.doesNotThrow(() => tracing.record(unrecordable));
  assert.doesNotThrow(() => tracing.record(step({ 'free.text': 'marker' })));
  await assert.doesNotReject(tracing.shutdown());
});
