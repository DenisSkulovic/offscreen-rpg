// One application process for the tests of the development group. argv[2] is JSON: { endpoint, service,
// deployment, marker }. It sends declared and undeclared signals through the real observability
// package, the undeclared ones first, then shuts down, which flushes everything it queued.
import { randomUUID } from 'node:crypto';
import process from 'node:process';
import { z } from 'zod';
import { SpanKind, context, metrics, trace } from '@opentelemetry/api';
import type { Attributes } from '@opentelemetry/api';
import { OTLPLogExporter } from '@opentelemetry/exporter-logs-otlp-grpc';
import { resourceFromAttributes } from '@opentelemetry/resources';
import {
  BatchLogRecordProcessor,
  LoggerProvider,
} from '@opentelemetry/sdk-logs';
import { startTelemetry } from '@offscreen/observability/startup';

const { endpoint, service, deployment, marker } = z
  .object({
    endpoint: z.string(),
    service: z.string(),
    deployment: z.string(),
    marker: z.string(),
  })
  .parse(JSON.parse(process.argv[2] ?? ''));

const telemetry = startTelemetry({
  serviceName: service,
  enabled: true,
  endpoint,
  deployment,
  traces: true,
});

// Loaded after the start, so that the SDK instruments the logger.
const { createLogger } = await import('@offscreen/observability');

const log = createLogger({ serviceName: service, level: 'info' });

const MODEL_CALL_MESSAGES = [
  'model call recorded input is missing or damaged',
  'model call run with another input than it recorded',
  'model call run with another wording, tool, model or setting than it recorded',
  'model call reply named several provider ids',
  'model call early provider id not recorded',
  'model call route is not an allocation of its operation',
  'usage warned of a model call settlement',
  'model call settlement closed after repeats',
  'model call settlement given up',
  'model call refused for the supplier account',
  'reconciled answer not recorded',
  'reconciled cost is above the reservation',
  'supplier record contradicts the reported cost',
  'reconciled cost refused',
  'supplier record is of another model or host',
];

const REQUEST: Attributes = {
  'http.request.method': 'GET',
  'offscreen.http.outcome': 'completed',
  'http.response.status_code': 200,
  'http.route': '/probe/:id',
};

/** One of each: a key, a message, a metric name, a metric attribute key and a span scope. */
function sendUndeclared(): void {
  log.info(
    { requestId: `${marker}-extra-key`, undeclaredField: 'x' },
    'request completed',
  );
  log.info({ requestId: `${marker}-message` }, 'probe undeclared message');
  const meter = metrics.getMeter('offscreen.http');
  meter.createCounter('probe.undeclared').add(1);
  meter
    .createHistogram('http.server.request.duration', { unit: 's' })
    .record(0.01, {
      ...REQUEST,
      'http.route': '/probe/extra-key',
      'user.id': 'u',
    });
  trace
    .getTracer('probe.undeclared.scope')
    .startSpan('probe-undeclared-span')
    .end();
}

/** A request span with its request record inside it, and its duration point. */
function sendRequest(): void {
  trace
    .getTracer('offscreen.http')
    .startActiveSpan(
      'GET /probe/:id',
      { kind: SpanKind.SERVER, attributes: REQUEST },
      (span) => {
        log.info(
          {
            requestId: marker,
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
  // A version that no producer uses (OBG-5).
  metrics
    .getMeter('offscreen.http', '9.9.9')
    .createHistogram('http.server.request.duration', { unit: 's' })
    .record(0.01, REQUEST);
}

/** The Web's request trace with Next's span and the API call's span, and its failure record inside it. */
function sendWebRequest(route: string): void {
  const undici = trace.getTracer(
    '@opentelemetry/instrumentation-undici',
    '0.33.0',
  );
  const failed = { 'http.response.status_code': 500 };
  trace.getTracer('offscreen.http').startActiveSpan(
    `GET ${route}`,
    {
      kind: SpanKind.SERVER,
      attributes: { ...REQUEST, ...failed, 'http.route': route },
    },
    (request) => {
      trace.getTracer('next.js', '0.0.1').startActiveSpan(
        `render route (app) ${route}`,
        {
          attributes: {
            'next.span_type': 'AppRender.getBodyResult',
            'next.route': route,
          },
        },
        (render) => {
          undici
            .startSpan('GET', {
              kind: SpanKind.CLIENT,
              attributes: { 'http.request.method': 'GET', ...failed },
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
          reference: marker,
        },
        'request failed',
      );
      request.end();
    },
  );
}

/** What the Web's browser report endpoint records (WEB-54), and its request duration. */
function sendWebReports(route: string): void {
  log.error(
    { route, errorClass: 'TypeError', reference: marker },
    'browser error',
  );
  metrics
    .getMeter('offscreen.http')
    .createHistogram('http.server.request.duration', { unit: 's' })
    .record(0.01, { ...REQUEST, 'http.route': route });
  const vitals = metrics.getMeter('offscreen.web.vitals');
  for (const [name, unit, value] of [
    ['largest_contentful_paint', 's', 1.2],
    ['interaction_to_next_paint', 's', 0.08],
    ['cumulative_layout_shift', '1', 0.02],
  ] as const) {
    vitals
      .createHistogram(`offscreen.web.vitals.${name}`, { unit })
      .record(value, { 'http.route': route });
  }
}

/** Every log record of Model Execution (MEX-208), with all the fields that any of them has. */
function sendModelCallRecords(): void {
  const fields = {
    usageAttemptId: marker,
    operationId: marker,
    ordinal: 1,
    effectIds: ['gen-1', 'gen-2'],
    effectId: 'gen-1',
    warnings: ['overrun'],
    costUsd: '0.5',
    source: 'llm',
    provider: 'openrouter',
    item: 'probe-model',
    tries: 2,
    failure: 'lock_timeout',
    reason: 'credit_short',
  };
  for (const message of MODEL_CALL_MESSAGES) {
    log.warn(fields, message);
  }
}

/** What a memory cache reports (CA-44 to CA-46). */
function sendCacheUse(): void {
  const meter = metrics.getMeter('offscreen.cache');
  const name = { 'offscreen.cache.name': 'probe' };
  const requests = meter.createCounter('offscreen.cache.requests', {
    unit: '{request}',
  });
  requests.add(1, { ...name, 'offscreen.cache.outcome': 'hit' });
  meter
    .createHistogram('offscreen.cache.load.duration', { unit: 's' })
    .record(0.01, name);
  meter
    .createCounter('offscreen.cache.evictions', { unit: '{entry}' })
    .add(1, name);
}

/** What the cache reports of a command to Redis (CA-61 to CA-63). */
function sendRedisCommand(): void {
  metrics
    .getMeter('offscreen.cache')
    .createHistogram('offscreen.redis.command.duration', { unit: 's' })
    .record(0.01, {
      'offscreen.redis.command': 'publish',
      'offscreen.redis.outcome': 'completed',
    });
}

/** What a Temporal Client reports of a Workflow start (OBS-68 to OBS-70). */
function sendWorkflowStart(): void {
  metrics
    .getMeter('offscreen.temporal')
    .createHistogram('offscreen.temporal.workflow.start.duration', {
      unit: 's',
    })
    .record(0.01, {
      'offscreen.temporal.workflow_type': 'storyAttemptWorkflow',
      'offscreen.temporal.outcome': 'completed',
    });
}

/** What object storage reports of a call (OBJ-45 to OBJ-47). */
function sendStorageCall(): void {
  metrics
    .getMeter('offscreen.object_storage')
    .createHistogram('offscreen.object_storage.operation.duration', {
      unit: 's',
    })
    .record(0.01, {
      'offscreen.object_storage.operation': 'get',
      'offscreen.object_storage.outcome': 'completed',
    });
}

/** What Billing reports of a call to Stripe (BIL-196, BIL-197). */
function sendStripeCall(): void {
  metrics
    .getMeter('offscreen.billing')
    .createHistogram('offscreen.billing.stripe.operation.duration', {
      unit: 's',
    })
    .record(0.01, {
      'offscreen.billing.stripe.operation': 'read_price',
      'offscreen.billing.stripe.outcome': 'completed',
    });
}

const TOOL_CALL: Attributes = {
  'gen_ai.operation.name': 'execute_tool',
  'gen_ai.tool.name': 'read_file',
  'offscreen.tool.ordinal': 0,
  'offscreen.tool.outcome': 'recoverable',
  'error.type': 'file-not-found',
};

const MODEL_CALL: Attributes = {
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
  'offscreen.model_call.result_code': 'cleanup_unconfirmed',
  'offscreen.model_call.settlement': 'unresolved',
  'offscreen.usage.cost_known': true,
  'offscreen.usage.cost_usd': 0.0001,
  'error.type': 'held',
};

function logAttempt(): void {
  log.info(
    { storyId: `${marker}-extra-key`, undeclaredField: 'x' },
    'story attempt ended',
  );
  log.warn(
    {
      storyId: marker,
      attemptId: marker,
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
  for (const ending of ['completed', 'failed']) {
    log.info(
      {
        activity: 'attemptRun',
        role: 'story-play',
        system: 'temporal',
        source: 'probe',
        unitId: marker,
        attempt: 1,
        durationMs: 3,
      },
      `activity ${ending}`,
    );
  }
}

/** The Worker's unit span with the attempt, its tool call and its model call inside, and their records. */
function sendAttempt(): void {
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
  const stories = trace.getTracer('offscreen.story-play');
  const inUnit = trace.setSpan(context.active(), unit);
  const attempt = stories.startSpan(
    'invoke_agent storyteller',
    {
      attributes: {
        'offscreen.story.id': marker,
        'offscreen.story.attempt.id': marker,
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
  stories
    .startSpan('execute_tool read_file', { attributes: TOOL_CALL }, inAttempt)
    .end();
  trace
    .getTracer('offscreen.model-execution')
    .startSpan('chat probe-model', { attributes: MODEL_CALL }, inAttempt)
    .end();
  context.with(inAttempt, logAttempt);
  attempt.end();
  unit.end();
}

/**
 * What the API writes of a report of a Redis connection (API-105), and the Worker (WRK-89). After
 * them, undeclared: a key beside them, a word no report has, and the messages they replaced.
 */
function sendRedisReports(): void {
  if (service === 'game-api') {
    for (const connection of ['commands', 'story notices', 'previews']) {
      log.warn({ report: marker }, `redis ${connection} connection`);
    }
    log.warn(
      { report: `${marker}-extra-key`, undeclaredField: 'x' },
      'redis commands connection',
    );
    log.warn('redis connection error');
    return;
  }
  for (const connection of ['commands', 'previews']) {
    for (const word of [
      'unreachable',
      'rejected',
      'silent',
      'lost',
      'restored',
    ]) {
      log.error(`redis ${connection} connection ${word}`);
    }
  }
  log.error({ undeclaredField: 'redis' }, 'redis commands connection lost');
  log.error('redis commands connection flapping');
  log.error('redis error');
  log.error('redis connection error');
}

/** What the Worker's Story Play role says of agent tracing (WRK-112). */
function sendTracingReports(): void {
  for (const word of [
    'off',
    'config_invalid',
    'span_rejected',
    'shutdown_failed',
    'start_failed',
  ]) {
    log.info({ role: 'story-play' }, `agent_tracing_${word}`);
  }
}

/**
 * What one run of `erase-accounts` records (AE-12, AE-15, WRK-113), in the fields its logger gives
 * them. After them, undeclared: each with a key beside them.
 */
function sendErasureRecords(): void {
  const records = [
    [
      'account erasure step failed',
      { step: 'details', failure: 'refused', sqlstate: 'P0001' },
    ],
    ['account erasure is late', { count: 1, oldestAgeSeconds: 2_764_802 }],
    [
      'worker command ended',
      { command: 'erase-accounts', erased: 2, unfinished: 1, overdue: 1 },
    ],
  ] as const;
  for (const [message, fields] of records) {
    log.error(fields, message);
    log.error({ ...fields, undeclaredField: 'erasure' }, message);
  }
}

/** The API's record of a Temporal it cannot reach (API-108), then the same with a key beside it. */
function sendTemporalReport(): void {
  if (service === 'game-api') {
    log.error('temporal cannot be reached');
    log.error({ undeclaredField: 'temporal' }, 'temporal cannot be reached');
  }
}

/**
 * A record whose resource carries a detected attribute, which the group removes (OBG-3). Built with
 * the SDK directly: the package never sends one.
 */
async function sendDetectedResource(): Promise<void> {
  const provider = new LoggerProvider({
    resource: resourceFromAttributes({
      'service.name': service,
      'service.instance.id': randomUUID(),
      'deployment.environment.name': deployment,
      'host.name': 'probe-host',
    }),
    processors: [
      new BatchLogRecordProcessor({
        exporter: new OTLPLogExporter({ url: endpoint }),
      }),
    ],
  });
  provider.getLogger('@opentelemetry/instrumentation-pino').emit({
    body: 'request completed',
    severityText: 'info',
    attributes: { service, requestId: `${marker}-resource` },
  });
  await provider.shutdown();
}

sendUndeclared();
if (service === 'game-web') {
  const route = '/stories/[storyId]';
  sendWebRequest(route);
  sendWebReports(route);
}
if (service === 'game-worker') {
  sendAttempt();
  sendTracingReports();
  sendErasureRecords();
}
if (service === 'game-api') {
  sendStripeCall();
}
if (service === 'game-api' || service === 'game-worker') {
  sendCacheUse();
  sendStorageCall();
  sendRedisCommand();
  sendWorkflowStart();
  sendRedisReports();
  sendTemporalReport();
  sendModelCallRecords();
}
sendRequest();
await telemetry.shutdown();
await sendDetectedResource();
