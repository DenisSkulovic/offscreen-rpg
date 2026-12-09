import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import http from 'node:http';
import {
  context,
  createTraceState,
  SpanKind,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { test } from 'node:test';
import { isAdmittedSpan, startAgentTracing } from '../../dist/agent-tracing.js';
const SCOPE = 'offscreen-agent-metadata';
const RESOURCE = resourceFromAttributes({
  'service.name': 'game-worker',
  'openinference.project.name': 'offscreen-development',
});

function validAttributes(name = 'story.generate') {
  const openInferenceKind =
    name === 'story.generate'
      ? 'LLM'
      : name === 'story.tool' || name === 'story.seal'
        ? 'TOOL'
        : 'CHAIN';
  return {
    'openinference.span.kind': openInferenceKind,
    'offscreen.attempt_id': '550e8400-e29b-41d4-a716-446655440000',
    'offscreen.step_ordinal': 1,
    'offscreen.try': 1,
    'offscreen.outcome': 'ok',
    'offscreen.coverage': 'observed',
    'llm.token_count.prompt': 0,
    'llm.token_count.completion': 0,
  };
}

function makeReadableSpan(overrides = {}) {
  const name = overrides.name ?? 'story.generate';
  const base = {
    name,
    kind: SpanKind.INTERNAL,
    spanContext: () => ({
      traceId: '00000000000000000000000000000001',
      spanId: '0000000000000001',
      traceFlags: 1,
    }),
    parentSpanContext: undefined,
    startTime: [1, 0],
    endTime: [1, 1],
    duration: [0, 1],
    status: { code: SpanStatusCode.OK },
    attributes: validAttributes(name),
    links: [],
    events: [],
    ended: true,
    resource: RESOURCE,
    instrumentationScope: { name: SCOPE },
    droppedAttributesCount: 0,
    droppedEventsCount: 0,
    droppedLinksCount: 0,
  };
  return { ...base, ...overrides };
}

function listenLoopbackCollector(handler) {
  return new Promise((resolve, reject) => {
    const server = http.createServer(handler);
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      resolve({
        port: address.port,
        url: `http://127.0.0.1:${address.port}/v1/traces`,
        close: () =>
          new Promise((closeResolve, closeReject) => {
            server.close((error) =>
              error ? closeReject(error) : closeResolve(),
            );
          }),
      });
    });
  });
}

function countSubstringInExports(exports, needle) {
  let total = 0;
  for (const buf of exports) {
    const text = buf.toString('latin1');
    let position = 0;
    while (position < text.length) {
      const index = text.indexOf(needle, position);
      if (index === -1) {
        break;
      }
      total += 1;
      position = index + needle.length;
    }
  }
  return total;
}

function exportBodiesContain(exports, needle) {
  for (const buf of exports) {
    if (buf.toString('latin1').includes(needle)) {
      return true;
    }
  }
  return false;
}

test('disabled or non-development configuration returns undefined without diagnostics', () => {
  const diagnostics = [];
  for (const options of [
    { deployment: undefined },
    {
      deployment: 'production',
      endpoint: 'http://127.0.0.1:4318/v1/traces',
      apiKey: 'token',
    },
    { deployment: 'development-poc' },
    { deployment: 'development-poc', endpoint: undefined, apiKey: undefined },
  ]) {
    const tracing = startAgentTracing({
      ...options,
      onDiagnostic: (code) => diagnostics.push(code),
    });
    assert.equal(tracing, undefined);
  }
  assert.equal(diagnostics.length, 0);
});

test('invalid configuration reports agent_tracing_config_invalid without echoing secrets', () => {
  const secret = 'super-secret-api-key-value';
  const diagnostics = [];
  const tracing = startAgentTracing({
    deployment: 'development-poc',
    endpoint: 'http://127.0.0.1:4318/v1/traces',
    onDiagnostic: (code) => diagnostics.push(code),
  });
  assert.equal(tracing, undefined);
  assert.deepEqual(diagnostics, ['agent_tracing_config_invalid']);
  assert.ok(!JSON.stringify(diagnostics).includes(secret));

  const invalidCases = [
    { endpoint: `http://evil.example/v1/traces`, apiKey: secret },
    { endpoint: 'https://127.0.0.1:4318/v1/traces', apiKey: 'local-test-key' },
    { endpoint: 'http://localhost:4318/v1/traces', apiKey: 'local-test-key' },
    { endpoint: 'http://127.0.0.1:80/v1/traces', apiKey: 'local-test-key' },
    {
      endpoint: 'http://127.0.0.1:4318/v1/traces?x=1',
      apiKey: 'local-test-key',
    },
    {
      endpoint: 'http://user:pass@127.0.0.1:4318/v1/traces',
      apiKey: 'local-test-key',
    },
    { endpoint: 'http://127.0.0.1:4318/v1/metrics', apiKey: 'local-test-key' },
    { endpoint: undefined, apiKey: 'local-test-key-only' },
    { endpoint: 'http://127.0.0.1:4318/v1/traces', apiKey: 'key\nwithnewline' },
  ];

  for (const options of invalidCases) {
    const caseDiagnostics = [];
    const result = startAgentTracing({
      deployment: 'development-poc',
      ...options,
      onDiagnostic: (code) => caseDiagnostics.push(code),
    });
    assert.equal(result, undefined, JSON.stringify(options));
    assert.deepEqual(caseDiagnostics, ['agent_tracing_config_invalid']);
    assert.ok(!JSON.stringify(caseDiagnostics).includes(secret));
  }
});

test('isAdmittedSpan accepts the complete expected span shape', () => {
  assert.equal(isAdmittedSpan(makeReadableSpan()), true);
});

test('isAdmittedSpan rejects scope extensions on an SDK-shaped readable span', async () => {
  const exporter = new InMemorySpanExporter();
  const provider = new BasicTracerProvider({
    resource: RESOURCE,
    spanProcessors: [new SimpleSpanProcessor(exporter)],
  });
  const tracer = provider.getTracer(SCOPE);
  const span = tracer.startSpan('story.generate', { kind: SpanKind.INTERNAL });
  span.setAttributes(validAttributes('story.generate'));
  span.end();
  const finishedBeforeShutdown = exporter.getFinishedSpans();
  await provider.shutdown();
  const [readable] = finishedBeforeShutdown;
  assert.ok(readable);
  assert.equal(isAdmittedSpan(readable), true);
  // This scope object belongs to the local provider above and nothing else.
  const scope = readable.instrumentationScope;
  scope.attributes = { sentinel: 'SCOPE_ATTR_SENTINEL_7f3a' };
  assert.equal(isAdmittedSpan(readable), false);
  delete scope.attributes;
  scope.droppedAttributesCount = 1;
  assert.equal(isAdmittedSpan(readable), false);
});

test('isAdmittedSpan rejects sentinel and unknown fields one at a time', () => {
  const sentinels = [
    () => makeReadableSpan({ name: 'story.unknown' }),
    () => makeReadableSpan({ name: 'toString' }),
    () => makeReadableSpan({ kind: SpanKind.CLIENT }),
    () =>
      makeReadableSpan({
        spanContext: () => ({
          traceId: 'not-a-valid-trace-id',
          spanId: '0000000000000001',
          traceFlags: 1,
        }),
      }),
    () =>
      makeReadableSpan({
        attributes: {
          ...validAttributes(),
          sentinel: 'x',
        },
      }),
    () =>
      makeReadableSpan({
        instrumentationScope: { name: SCOPE, version: '1.0.0' },
      }),
    () =>
      makeReadableSpan({
        instrumentationScope: {
          name: SCOPE,
          attributes: { sentinel: 'SCOPE_ATTR_SENTINEL_7f3a' },
        },
      }),
    () =>
      makeReadableSpan({
        instrumentationScope: { name: SCOPE, droppedAttributesCount: 1 },
      }),
    () =>
      makeReadableSpan({
        instrumentationScope: {
          name: SCOPE,
          unexpectedScopeField: 'sentinel',
        },
      }),
    () =>
      makeReadableSpan({
        resource: resourceFromAttributes({
          'service.name': 'game-worker',
          'openinference.project.name': 'wrong-project',
        }),
      }),
    () => makeReadableSpan({ status: { code: 99 } }),
    () =>
      makeReadableSpan({
        status: { code: SpanStatusCode.ERROR, message: 'nope' },
      }),
    () =>
      makeReadableSpan({
        links: [
          {
            context: {
              traceId: '0'.repeat(32),
              spanId: '0'.repeat(16),
              traceFlags: 1,
            },
          },
        ],
      }),
    () => makeReadableSpan({ events: [{ name: 'e', time: [1, 0] }] }),
    () => makeReadableSpan({ droppedLinksCount: 1 }),
    () =>
      makeReadableSpan({
        attributes: {
          ...validAttributes(),
          'openinference.span.kind': 'CHAIN',
        },
      }),
    () =>
      makeReadableSpan({
        attributes: {
          'openinference.span.kind': 'LLM',
          'offscreen.outcome': 'not-an-outcome',
        },
      }),
  ];
  for (const build of sentinels) {
    assert.equal(isAdmittedSpan(build()), false, build.toString());
  }
});

test('tracer forwards only admitted spans to the loopback collector', async () => {
  const exports = [];
  const collector = await listenLoopbackCollector((request, response) => {
    if (request.method === 'POST' && request.url === '/v1/traces') {
      assert.equal(request.headers.authorization, 'Bearer local-test-key');
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        exports.push(Buffer.concat(chunks));
        response.writeHead(200);
        response.end();
      });
      return;
    }
    response.writeHead(404);
    response.end();
  });

  const tracing = startAgentTracing({
    deployment: 'development-poc',
    endpoint: collector.url,
    apiKey: 'local-test-key',
  });
  assert.ok(tracing);

  const good = tracing.tracer.startSpan('story.generate', {
    kind: SpanKind.INTERNAL,
  });
  good.setAttributes(validAttributes('story.generate'));
  good.end();

  const bad = tracing.tracer.startSpan('story.generate', {
    kind: SpanKind.INTERNAL,
  });
  bad.setAttributes({
    ...validAttributes('story.generate'),
    'offscreen.outcome': 'illegal-outcome',
  });
  bad.end();

  await tracing.shutdown();
  await collector.close();

  assert.equal(exports.length, 1);
  assert.equal(tracing.rejectedSpanCount(), 1);
});

test('first admission rejection emits one span_rejected diagnostic', async () => {
  const collector = await listenLoopbackCollector((_request, response) => {
    response.writeHead(200);
    response.end();
  });
  const diagnostics = [];
  const tracing = startAgentTracing({
    deployment: 'development-poc',
    endpoint: collector.url,
    apiKey: 'local-test-key',
    onDiagnostic: (code) => diagnostics.push(code),
  });

  for (let index = 0; index < 2; index += 1) {
    const span = tracing.tracer.startSpan('story.tool', {
      kind: SpanKind.CLIENT,
    });
    span.setAttributes(validAttributes('story.tool'));
    span.end();
  }

  await tracing.shutdown();
  await collector.close();

  assert.deepEqual(diagnostics, ['agent_tracing_span_rejected']);
  assert.equal(tracing.rejectedSpanCount(), 2);
});

test('queue overflow drops spans without policy rejection', async () => {
  const exports = [];
  const collector = await listenLoopbackCollector((request, response) => {
    if (request.method === 'POST' && request.url === '/v1/traces') {
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        exports.push(Buffer.concat(chunks));
        response.writeHead(200);
        response.end();
      });
      return;
    }
    response.writeHead(404);
    response.end();
  });

  const tracing = startAgentTracing({
    deployment: 'development-poc',
    endpoint: collector.url,
    apiKey: 'local-test-key',
  });
  assert.ok(tracing);

  const spanName = 'story.bind';
  for (let index = 0; index < 400; index += 1) {
    const span = tracing.tracer.startSpan(spanName, {
      kind: SpanKind.INTERNAL,
    });
    span.setAttributes(validAttributes(spanName));
    span.end();
  }

  await tracing.shutdown();
  await collector.close();

  const exportedNameCount = countSubstringInExports(exports, spanName);
  assert.ok(
    exportedNameCount > 0,
    'expected at least one admitted span exported',
  );
  assert.ok(exportedNameCount < 400);
  assert.equal(tracing.rejectedSpanCount(), 0);
});

test('rejected spans do not leak markers into export bodies', async () => {
  const exports = [];
  const collector = await listenLoopbackCollector((request, response) => {
    if (request.method === 'POST' && request.url === '/v1/traces') {
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        exports.push(Buffer.concat(chunks));
        response.writeHead(200);
        response.end();
      });
      return;
    }
    response.writeHead(404);
    response.end();
  });

  const tracing = startAgentTracing({
    deployment: 'development-poc',
    endpoint: collector.url,
    apiKey: 'local-test-key',
  });
  assert.ok(tracing);

  const admittedName = 'story.opening';
  const markerName = 'LEAK_NAME_sentinel_7f3a';
  const markerAttrKey = 'LEAK_ATTR_KEY_sentinel_7f3a';
  const markerAttrValue = 'LEAK_ATTR_VAL_sentinel_7f3a';
  const markerStatusMessage = 'LEAK_STATUS_sentinel_7f3a';
  const markerEvent = 'LEAK_EVENT_sentinel_7f3a';
  const markerLinkAttr = 'LEAK_LINK_ATTR_sentinel_7f3a';
  const markerTracestate = 'LEAK_TRACESTATE_sentinel_7f3a';

  const admitted = tracing.tracer.startSpan(admittedName, {
    kind: SpanKind.INTERNAL,
  });
  admitted.setAttributes(validAttributes(admittedName));
  admitted.end();

  const badName = tracing.tracer.startSpan(markerName, {
    kind: SpanKind.INTERNAL,
  });
  badName.setAttributes(validAttributes('story.generate'));
  badName.end();

  const badAttrKey = tracing.tracer.startSpan('story.generate', {
    kind: SpanKind.INTERNAL,
  });
  badAttrKey.setAttributes({
    ...validAttributes('story.generate'),
    [markerAttrKey]: 'x',
  });
  badAttrKey.end();

  const badAttrValue = tracing.tracer.startSpan('story.generate', {
    kind: SpanKind.INTERNAL,
  });
  badAttrValue.setAttributes({
    ...validAttributes('story.generate'),
    'offscreen.outcome': markerAttrValue,
  });
  badAttrValue.end();

  const badStatus = tracing.tracer.startSpan('story.generate', {
    kind: SpanKind.INTERNAL,
  });
  badStatus.setAttributes(validAttributes('story.generate'));
  badStatus.setStatus({
    code: SpanStatusCode.ERROR,
    message: markerStatusMessage,
  });
  badStatus.end();

  const badEvent = tracing.tracer.startSpan('story.generate', {
    kind: SpanKind.INTERNAL,
  });
  badEvent.setAttributes(validAttributes('story.generate'));
  badEvent.addEvent(markerEvent);
  badEvent.end();

  const badLink = tracing.tracer.startSpan('story.generate', {
    kind: SpanKind.INTERNAL,
    links: [
      {
        context: {
          traceId: '00000000000000000000000000000003',
          spanId: '0000000000000003',
          traceFlags: 1,
        },
        attributes: { leak: markerLinkAttr },
      },
    ],
  });
  badLink.setAttributes(validAttributes('story.generate'));
  badLink.end();

  const remoteParent = trace.setSpanContext(context.active(), {
    traceId: '00000000000000000000000000000004',
    spanId: '0000000000000004',
    traceFlags: 1,
    isRemote: true,
    traceState: createTraceState().set('vendor', markerTracestate),
  });
  context.with(remoteParent, () => {
    const badTraceState = tracing.tracer.startSpan(
      'story.recover',
      { kind: SpanKind.INTERNAL },
      remoteParent,
    );
    badTraceState.setAttributes(validAttributes('story.recover'));
    badTraceState.end();
  });

  await tracing.shutdown();
  await collector.close();

  const markers = [
    markerName,
    markerAttrKey,
    markerAttrValue,
    markerStatusMessage,
    markerEvent,
    markerLinkAttr,
    markerTracestate,
  ];
  for (const marker of markers) {
    assert.equal(
      exportBodiesContain(exports, marker),
      false,
      `export leaked ${marker}`,
    );
  }
  assert.ok(exportBodiesContain(exports, admittedName));
  assert.equal(tracing.rejectedSpanCount(), markers.length);
});

test('collector HTTP 500 still allows shutdown to resolve', async () => {
  const collector = await listenLoopbackCollector((_request, response) => {
    response.writeHead(500);
    response.end();
  });
  const tracing = startAgentTracing({
    deployment: 'development-poc',
    endpoint: collector.url,
    apiKey: 'local-test-key',
  });
  assert.ok(tracing);
  const span = tracing.tracer.startSpan('story.release', {
    kind: SpanKind.INTERNAL,
  });
  span.setAttributes(validAttributes('story.release'));
  span.end();
  await tracing.shutdown();
  await collector.close();
});

test('unreachable collector shutdown is idempotent and does not fail caller', async () => {
  const tracing = startAgentTracing({
    deployment: 'development-poc',
    endpoint: 'http://127.0.0.1:65534/v1/traces',
    apiKey: 'local-test-key',
  });
  assert.ok(tracing);
  const span = tracing.tracer.startSpan('story.close', {
    kind: SpanKind.INTERNAL,
  });
  span.setAttributes(validAttributes('story.close'));
  span.end();
  const first = tracing.shutdown();
  assert.equal(tracing.shutdown(), first);
  await first;
});

test('startAgentTracing does not replace the global tracer provider', async () => {
  const before = trace.getTracerProvider();
  const tracing = startAgentTracing({
    deployment: 'development-poc',
    endpoint: 'http://127.0.0.1:4318/v1/traces',
    apiKey: 'local-test-key',
  });
  assert.ok(tracing);
  assert.equal(trace.getTracerProvider(), before);
  await tracing.shutdown();
});

test('isAdmittedSpan rejects legacy token attribute keys', () => {
  for (const legacyKey of [
    'offscreen.input_tokens',
    'offscreen.output_tokens',
  ]) {
    assert.equal(
      isAdmittedSpan(
        makeReadableSpan({
          attributes: {
            ...validAttributes(),
            [legacyKey]: 1,
          },
        }),
      ),
      false,
    );
    assert.equal(
      isAdmittedSpan(
        makeReadableSpan({
          attributes: {
            ...validAttributes(),
            'llm.token_count.prompt': 0,
            'llm.token_count.completion': 0,
            [legacyKey]: 1,
          },
        }),
      ),
      false,
    );
  }
});

test('isAdmittedSpan rejects invalid values for newly admitted attribute keys', () => {
  const sentinel = 'ATTR_VAL_SENTINEL_7f3a';
  const cases = [
    () =>
      makeReadableSpan({
        attributes: {
          ...validAttributes(),
          'session.id': 'not-a-uuid',
        },
      }),
    () =>
      makeReadableSpan({
        attributes: {
          ...validAttributes(),
          'tool.name': sentinel,
        },
      }),
    () =>
      makeReadableSpan({
        attributes: {
          ...validAttributes(),
          'offscreen.transport': sentinel,
        },
      }),
    () =>
      makeReadableSpan({
        attributes: {
          ...validAttributes(),
          'offscreen.dispatch': sentinel,
        },
      }),
    () =>
      makeReadableSpan({
        attributes: {
          ...validAttributes(),
          'offscreen.settlement': sentinel,
        },
      }),
    () =>
      makeReadableSpan({
        attributes: {
          ...validAttributes(),
          'offscreen.hold_reason': sentinel,
        },
      }),
    () =>
      makeReadableSpan({
        attributes: {
          ...validAttributes(),
          'offscreen.cost_usd': sentinel,
        },
      }),
    () =>
      makeReadableSpan({
        attributes: {
          ...validAttributes(),
          'llm.token_count.prompt': -1,
        },
      }),
  ];
  for (const build of cases) {
    assert.equal(isAdmittedSpan(build()), false, build.toString());
  }
});

test('record exports an admitted span with error status and renamed token keys', async () => {
  const exports = [];
  const attemptId = '550e8400-e29b-41d4-a716-446655440000';
  const collector = await listenLoopbackCollector((request, response) => {
    if (request.method === 'POST' && request.url === '/v1/traces') {
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        exports.push(Buffer.concat(chunks));
        response.writeHead(200);
        response.end();
      });
      return;
    }
    response.writeHead(404);
    response.end();
  });

  const tracing = startAgentTracing({
    deployment: 'development-poc',
    endpoint: collector.url,
    apiKey: 'local-test-key',
  });
  assert.ok(tracing);

  const endedAtMs = Date.now();
  const startedAtMs = endedAtMs - 50;
  tracing.record({
    span: 'story.tool',
    startedAtMs,
    endedAtMs,
    outcome: 'ok',
    failed: true,
    attemptId,
    step: 2,
    try: 1,
    toolName: 'read_file',
    transport: 'live',
    dispatch: 'sent',
    settlement: 'compatible',
    inputTokens: 12,
    outputTokens: 3,
    costUsd: '0.25',
  });

  await tracing.shutdown();
  await collector.close();

  assert.equal(exports.length, 1);
  assert.equal(tracing.rejectedSpanCount(), 0);
  const body = exports[0].toString('latin1');
  assert.ok(body.includes('story.tool'));
  assert.ok(body.includes(attemptId));
  assert.ok(body.includes('session.id'));
  assert.ok(body.includes('read_file'));
  assert.ok(body.includes('llm.token_count.prompt'));
  assert.ok(body.includes('llm.token_count.completion'));
  assert.ok(body.includes('0.25'));
  assert.ok(!body.includes('offscreen.input_tokens'));
  assert.ok(!body.includes('offscreen.output_tokens'));
  const exportTail = exports[0].subarray(Math.max(0, exports[0].length - 40));
  assert.ok(
    exportTail.includes(Buffer.from([0x18, 0x02])),
    'expected OTLP proto status code ERROR (2)',
  );
  assert.equal(body.includes('STATUS_MSG_SENTINEL'), false);
});

test('record omits invalid optional fields without leaking sentinels', async () => {
  const exports = [];
  const sentinel = 'RECORD_OPT_SENTINEL_7f3a';
  const collector = await listenLoopbackCollector((request, response) => {
    if (request.method === 'POST' && request.url === '/v1/traces') {
      const chunks = [];
      request.on('data', (chunk) => chunks.push(chunk));
      request.on('end', () => {
        exports.push(Buffer.concat(chunks));
        response.writeHead(200);
        response.end();
      });
      return;
    }
    response.writeHead(404);
    response.end();
  });

  const tracing = startAgentTracing({
    deployment: 'development-poc',
    endpoint: collector.url,
    apiKey: 'local-test-key',
  });
  assert.ok(tracing);

  const endedAtMs = Date.now();
  tracing.record({
    span: 'story.generate',
    startedAtMs: endedAtMs - 10,
    endedAtMs,
    outcome: 'ok',
    failed: false,
    toolName: sentinel,
    holdReason: sentinel,
    transport: sentinel,
    dispatch: sentinel,
    settlement: sentinel,
    costUsd: sentinel,
  });

  await tracing.shutdown();
  await collector.close();

  assert.equal(exports.length, 1);
  assert.equal(tracing.rejectedSpanCount(), 0);
  assert.equal(exportBodiesContain(exports, sentinel), false);
});

test('record does not throw after shutdown', async () => {
  const collector = await listenLoopbackCollector((_request, response) => {
    response.writeHead(200);
    response.end();
  });
  const tracing = startAgentTracing({
    deployment: 'development-poc',
    endpoint: collector.url,
    apiKey: 'local-test-key',
  });
  await tracing.shutdown();
  assert.doesNotThrow(() => {
    tracing.record({
      span: 'story.bind',
      startedAtMs: 1,
      endedAtMs: 2,
      outcome: 'bound',
      failed: false,
    });
  });
  await collector.close();
});

test('repeated shutdown on a hanging collector does not fail the caller', async () => {
  const collector = await listenLoopbackCollector(() => {
    // hang: never respond
  });
  const tracing = startAgentTracing({
    deployment: 'development-poc',
    endpoint: collector.url,
    apiKey: 'local-test-key',
  });
  const span = tracing.tracer.startSpan('story.publish', {
    kind: SpanKind.INTERNAL,
  });
  span.setAttributes(validAttributes('story.publish'));
  span.end();

  const first = tracing.shutdown();
  assert.equal(tracing.shutdown(), first);
  await first;
  await collector.close();
});
