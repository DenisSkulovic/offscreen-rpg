import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { test } from 'node:test';
import { trace } from '@opentelemetry/api';
import { startAgentTracing } from '../../dist/agent-tracing.js';
import { httpReceiver, sleep } from '../otlp-receivers.mjs';

const KEY = 'test-key-canary';
const VOCABULARY = {
  'demo.step': {
    kind: 'LLM',
    attributes: {
      'session.id': { type: 'uuid' },
      'demo.outcome': { type: 'enum', values: ['ok', 'failed'] },
      'demo.count': { type: 'integer', min: 0, max: 100 },
      'demo.cost': { type: 'decimal' },
    },
  },
  'demo.other': {
    kind: 'CHAIN',
    attributes: { 'session.id': { type: 'uuid' } },
  },
};

function start(endpoint, options = {}) {
  const diagnostics = [];
  const tracing = startAgentTracing({
    endpoint,
    apiKey: KEY,
    serviceName: 'probe-worker',
    projectName: 'probe-project',
    vocabulary: VOCABULARY,
    onDiagnostic: (code) => diagnostics.push(code),
    ...options,
  });
  return { tracing, diagnostics };
}

function step(attributes = {}, overrides = {}) {
  return {
    name: 'demo.step',
    startedAtMs: Date.now() - 5,
    endedAtMs: Date.now(),
    failed: false,
    attributes: {
      'session.id': randomUUID(),
      'demo.outcome': 'ok',
      'demo.count': 3,
      'demo.cost': '0.0125',
      ...attributes,
    },
    ...overrides,
  };
}

// OTLP protobuf: Span.status (field 15, length 2) holding only Status.code (field 3) = ERROR (2).
const ERROR_STATUS_WITHOUT_MESSAGE = '\x7a\x02\x18\x02';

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
  const receiver = await httpReceiver();
  const { tracing } = start(receiver.endpoint);
  tracing.record(step());
  assert.equal(trace.getTracer('probe').startSpan('x').isRecording(), false);
  await tracing.shutdown();
  await receiver.close();
});

test('OBS-25 a declared record is exported with the key, resource, kind, attributes and an error status without message', async () => {
  const receiver = await httpReceiver();
  const { tracing, diagnostics } = start(receiver.endpoint);
  const attemptId = randomUUID();
  tracing.record(step({ 'session.id': attemptId }, { failed: true }));
  await tracing.shutdown();
  await receiver.close();

  assert.equal(receiver.requests.length, 1);
  assert.equal(receiver.requests[0].headers.authorization, `Bearer ${KEY}`);
  const body = receiver.bodies();
  for (const expected of [
    'probe-worker',
    'openinference.project.name',
    'probe-project',
    'demo.step',
    'openinference.span.kind',
    'LLM',
    attemptId,
    'demo.outcome',
    '0.0125',
    ERROR_STATUS_WITHOUT_MESSAGE,
  ]) {
    assert.ok(body.includes(expected), `missing ${JSON.stringify(expected)}`);
  }
  assert.deepEqual(diagnostics, []);
});

test('OBS-26 OBS-27 a record with anything undeclared or unaccepted is dropped whole, and reported once', async () => {
  const receiver = await httpReceiver();
  const { tracing, diagnostics } = start(receiver.endpoint);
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
  await receiver.close();

  const body = receiver.bodies();
  assert.ok(body.includes(kept));
  for (const marker of ['marker', 'demo.unknown', 'free.text', ...droppedIds]) {
    assert.equal(body.includes(marker), false, `${marker} was exported`);
  }
  assert.deepEqual(diagnostics, ['agent_tracing_span_rejected']);
});

test('OBS-27 record never throws, also on malformed input and after shutdown', async () => {
  const { tracing } = start('http://127.0.0.1:9/v1/traces');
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

test(
  'OBS-28 OBS-29 shutdown resolves once within the bound for a failing, silent or absent endpoint, and reports a failed export',
  { timeout: 30_000 },
  async () => {
    const failing = await httpReceiver((_request, response) =>
      response.writeHead(500).end(),
    );
    const silent = await httpReceiver(() => {
      void 0;
    });
    for (const [endpoint, expected] of [
      [failing.endpoint, ['agent_tracing_shutdown_failed']],
      [silent.endpoint, ['agent_tracing_shutdown_failed']],
      ['http://127.0.0.1:9/v1/traces', ['agent_tracing_shutdown_failed']],
    ]) {
      const { tracing, diagnostics } = start(endpoint);
      tracing.record(step());
      const started = performance.now();
      const first = tracing.shutdown();
      assert.equal(tracing.shutdown(), first);
      await first;
      assert.ok(
        performance.now() - started < 5_500,
        `${endpoint} exceeded the bound`,
      );
      assert.deepEqual(diagnostics, expected, endpoint);
    }
    await failing.close();
    await silent.close();
  },
);

test(
  'OBS-31 at queue capacity new records are dropped and nothing blocks',
  { timeout: 30_000 },
  async () => {
    const silent = await httpReceiver(() => {
      void 0;
    });
    const { tracing } = start(silent.endpoint);
    const ids = [];
    const started = performance.now();
    for (let i = 0; i < 1000; i++) {
      const id = randomUUID();
      ids.push(id);
      tracing.record(step({ 'session.id': id }));
    }
    assert.ok(performance.now() - started < 1_000, 'recording blocked');
    await sleep(100);
    await tracing.shutdown();
    await silent.close();
    const body = silent.bodies();
    const sent = ids.filter((id) => body.includes(id)).length;
    assert.ok(sent < 1000, 'every record was queued');
  },
);

test('OBS-27 record never throws when the span cannot be recorded, and a throwing diagnostic callback changes nothing', async () => {
  const { tracing } = start('http://127.0.0.1:9/v1/traces', {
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
