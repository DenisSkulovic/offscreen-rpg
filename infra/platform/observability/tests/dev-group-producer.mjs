// One producer process for the development group's specification suite. argv[2] is JSON:
// { endpoint, service, deployment, markers }. It sends declared and undeclared signals through the
// real observability package, then shuts down, which flushes everything it queued.
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const PACKAGE = fileURLToPath(
  new URL('../../../../packages/foundation/observability/', import.meta.url),
);
const { startTelemetry } = await import(
  `${PACKAGE}dist/src/telemetry/telemetry.module.js`
);
const options = JSON.parse(process.argv[2]);
const markers = options.markers;

const telemetry = startTelemetry({
  serviceName: options.service,
  enabled: true,
  endpoint: options.endpoint,
  deployment: options.deployment,
  traces: true,
});
const { createLogger } = await import(`${PACKAGE}dist/src/index.js`);
// Resolved from the SDK's own dependency tree, so the API and log modules are the instances the SDK registered.
const fromSdk = createRequire(
  createRequire(`${PACKAGE}package.json`).resolve('@opentelemetry/sdk-node'),
);
const api = fromSdk('@opentelemetry/api');
const log = createLogger({ serviceName: options.service, level: 'info' });

const declared = {
  'http.request.method': 'GET',
  'offscreen.http.outcome': 'completed',
  'http.response.status_code': 200,
  'http.route': '/probe/:id',
};

// The Web's own signals (OBG-30): a request trace with Next's span and the API call's span, its
// failure record inside it, and its duration point.
if (options.service === 'game-web') {
  const route = '/stories/[storyId]';
  api.trace.getTracer('offscreen.http').startActiveSpan(
    `GET ${route}`,
    {
      kind: api.SpanKind.SERVER,
      attributes: {
        ...declared,
        'http.route': route,
        'http.response.status_code': 500,
      },
    },
    (span) => {
      api.trace.getTracer('next.js', '0.0.1').startActiveSpan(
        `render route (app) ${route}`,
        {
          attributes: {
            'next.span_type': 'AppRender.getBodyResult',
            'next.route': route,
          },
        },
        (render) => {
          api.trace
            .getTracer('@opentelemetry/instrumentation-undici', '0.33.0')
            .startSpan('GET', {
              kind: api.SpanKind.CLIENT,
              attributes: {
                'http.request.method': 'GET',
                'http.response.status_code': 500,
              },
            })
            .end();
          render.end();
        },
      );
      log.error(
        {
          method: 'GET',
          status: 500,
          route,
          errorClass: 'SessionBackendError',
          reference: markers.declared,
        },
        'request failed',
      );
      span.end();
    },
  );
  api.metrics
    .getMeter('offscreen.http')
    .createHistogram('http.server.request.duration', { unit: 's' })
    .record(0.01, { ...declared, 'http.route': route });
  // What the browser report endpoint records (WEB-54).
  log.error(
    { route, errorClass: 'TypeError', reference: markers.declared },
    'browser error',
  );
  const vitals = api.metrics.getMeter('offscreen.web.vitals');
  for (const [name, unit, value] of [
    ['largest_contentful_paint', 's', 1.2],
    ['interaction_to_next_paint', 's', 0.08],
    ['cumulative_layout_shift', '1', 0.02],
  ]) {
    vitals
      .createHistogram(`offscreen.web.vitals.${name}`, { unit })
      .record(value, { 'http.route': route });
  }
}

// The Worker's Storyteller signals (OBG-37): a unit span, the attempt, tool call and model call
// spans inside it, and the unit and attempt-end records.
if (options.service === 'game-worker') {
  const { context, trace } = api;
  const identity = {
    'offscreen.story.id': markers.declared,
    'offscreen.story.attempt.id': markers.declared,
  };
  const unit = trace.getTracer('offscreen.worker').startSpan('process probe', {
    attributes: {
      'messaging.system': 'temporal',
      'messaging.destination.name': 'probe',
      'messaging.operation.type': 'process',
      'messaging.message.id': 'probe',
      'offscreen.worker.role': 'story-play',
      'offscreen.worker.unit.kind': 'attemptRun',
      'offscreen.worker.unit.attempt': 1,
      'offscreen.worker.outcome': 'completed',
    },
  });
  const inUnit = trace.setSpan(context.active(), unit);
  const attempt = trace.getTracer('offscreen.story-play').startSpan(
    'invoke_agent storyteller',
    {
      attributes: {
        ...identity,
        'gen_ai.operation.name': 'invoke_agent',
        'gen_ai.agent.name': 'storyteller',
        'offscreen.story.step.kind': 'opening',
        'offscreen.story.mode': 'scripted',
        'offscreen.story.attempt.outcome': 'failed',
        'offscreen.story.attempt.reason': 'model_failure',
        'offscreen.story.turn.code': 'generation-failed',
      },
    },
    inUnit,
  );
  const inAttempt = trace.setSpan(inUnit, attempt);
  trace
    .getTracer('offscreen.story-play')
    .startSpan(
      'execute_tool read_file',
      {
        attributes: {
          'gen_ai.operation.name': 'execute_tool',
          'gen_ai.tool.name': 'read_file',
          'offscreen.tool.ordinal': 0,
          'offscreen.tool.outcome': 'recoverable',
          'error.type': 'file-not-found',
        },
      },
      inAttempt,
    )
    .end();
  trace
    .getTracer('offscreen.model-execution')
    .startSpan(
      'chat probe-model',
      {
        attributes: {
          'gen_ai.operation.name': 'chat',
          'gen_ai.response.id': 'gen-probe',
          'gen_ai.response.finish_reasons': ['stop'],
          'gen_ai.usage.cache_read.input_tokens': 2,
          'gen_ai.usage.reasoning.output_tokens': 1,
          'offscreen.model_call.settlement_reason': 'usage-refused',
          'offscreen.model_call.proposed_calls': 1,
          'offscreen.story.id': 'probe-story',
          'offscreen.story.attempt.id': 'probe-attempt',
          'gen_ai.provider.name': 'probe',
          'gen_ai.request.model': 'probe-model',
          'gen_ai.usage.input_tokens': 4,
          'gen_ai.usage.output_tokens': 3,
          'offscreen.model_call.step': 1,
          'offscreen.model_call.try': 1,
          'offscreen.model_call.dispatch': 'sent',
          'offscreen.model_call.outcome': 'held',
          'offscreen.model_call.result': 'unknown',
          'offscreen.model_call.result_code': 'cleanup-unconfirmed',
          'offscreen.model_call.settlement': 'unresolved',
          'offscreen.usage.cost_known': true,
          'offscreen.usage.cost_usd': 0.0001,
          'error.type': 'held',
        },
      },
      inAttempt,
    )
    .end();
  context.with(inAttempt, () => {
    log.warn(
      {
        storyId: markers.declared,
        attemptId: markers.declared,
        stepKind: 'opening',
        mode: 'scripted',
        outcome: 'failed',
        reason: 'model_failure',
        modelCalls: 2,
        inputTokens: 4,
        outputTokens: 3,
        costUsd: 0.000123,
        costEstimatedCalls: 0,
        toolCalls: 1,
        refusedCalls: 0,
      },
      'story attempt ended',
    );
    log.info(
      {
        activity: 'attemptRun',
        role: 'story-play',
        system: 'temporal',
        source: 'probe',
        unitId: markers.declared,
        attempt: 1,
        durationMs: 3,
      },
      'activity completed',
    );
    log.info(
      { storyId: markers.extraKey, undeclaredField: 'x' },
      'story attempt ended',
    );
  });
  attempt.end();
  unit.end();
}

// Declared: a request span with its request record inside it, and its duration point. The meter's
// version is one no producer uses (OBG-5).
api.trace
  .getTracer('offscreen.http')
  .startActiveSpan(
    'GET /probe/:id',
    { kind: api.SpanKind.SERVER, attributes: declared },
    (span) => {
      log.info(
        {
          requestId: markers.declared,
          method: 'GET',
          status: 200,
          route: '/probe/:id',
          responseTime: 3,
        },
        'request completed',
      );
      span.end();
    },
  );
api.metrics
  .getMeter('offscreen.http', '9.9.9')
  .createHistogram('http.server.request.duration', { unit: 's' })
  .record(0.01, declared);

// Undeclared: a key, a message, a metric name, a metric attribute key and a span scope.
log.info(
  { requestId: markers.extraKey, undeclaredField: 'x' },
  'request completed',
);
log.info({ requestId: markers.message }, 'probe undeclared message');
api.metrics.getMeter('offscreen.http').createCounter('probe.undeclared').add(1);
api.metrics
  .getMeter('offscreen.http')
  .createHistogram('http.server.request.duration', { unit: 's' })
  .record(0.01, {
    ...declared,
    'http.route': '/probe/extra-key',
    'user.id': 'u',
  });
api.trace
  .getTracer('probe.undeclared.scope')
  .startSpan('probe-undeclared-span')
  .end();

await telemetry.shutdown();

// A record whose resource carries a detected attribute, which the group removes (OBG-6). Built
// with the SDK directly: the package never sends one.
if (markers.resource) {
  const { LoggerProvider, BatchLogRecordProcessor } = fromSdk(
    '@opentelemetry/sdk-logs',
  );
  const { OTLPLogExporter } = createRequire(`${PACKAGE}package.json`)(
    '@opentelemetry/exporter-logs-otlp-grpc',
  );
  const { resourceFromAttributes } = createRequire(`${PACKAGE}package.json`)(
    '@opentelemetry/resources',
  );
  const provider = new LoggerProvider({
    resource: resourceFromAttributes({
      'service.name': options.service,
      'service.instance.id': randomUUID(),
      'deployment.environment.name': options.deployment,
      'host.name': markers.resource,
    }),
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({ url: options.endpoint }),
      }),
    ],
  });
  provider.getLogger('@opentelemetry/instrumentation-pino').emit({
    body: 'request completed',
    severityNumber: 9,
    severityText: 'info',
    attributes: { service: options.service, requestId: markers.resource },
  });
  await provider.shutdown();
}
