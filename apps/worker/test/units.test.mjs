// What the host records about each unit: its identity in the role's records, its metrics and its
// span. Real OpenTelemetry SDK providers collect in memory; the Activity context is a stand-in.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { context, metrics, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { createLogger } from '@offscreen/observability';
import {
  ActivityCancellationDetails,
  ApplicationFailure,
  CancelledFailure,
  defaultPayloadConverter,
} from '@temporalio/common';
import { UnitObservationService } from '../dist/host/queue/observation/unit-observation.service.js';
import { toUnitLogRecord } from '../dist/host/queue/observation/unit-record.mapper.js';
import { TaskQueueService } from '../dist/host/queue/task-queue.service.js';

class Reader extends MetricReader {
  onForceFlush() {
    return Promise.resolve();
  }
  onShutdown() {
    return Promise.resolve();
  }
}
const reader = new Reader();
metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
const spans = new InMemorySpanExporter();
trace.setGlobalTracerProvider(
  new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(spans)] }),
);
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
propagation.setGlobalPropagator(new W3CTraceContextPropagator());

const records = [];
const logger = createLogger(
  { serviceName: 'game-worker' },
  { write: (line) => records.push(JSON.parse(line)) },
);

/** The interceptor the queue hands to the Worker it creates, over a stand-in SDK. */
async function interceptor() {
  let options;
  const temporal = {
    installRuntime: () => undefined,
    connect: async () => ({}),
    createWorker: async (given) => {
      options = given;
      return { getState: () => 'INITIALIZED' };
    },
    isServing: async () => true,
  };
  const queue = new TaskQueueService(
    temporal,
    new UnitObservationService(logger),
    {
      WORKER_ROLE: 'story-play',
      TEMPORAL_TASK_QUEUE: 'story-play-queue',
      WORKER_ACTIVITY_SLOTS: 1,
      HEALTH_READY_TIMEOUT_MS: 1000,
    },
  );
  await queue.open({});
  return options.interceptors.activity[0];
}

const execute = await interceptor();
const SOURCE = {
  'messaging.system': 'temporal',
  'messaging.destination.name': 'story-play-queue',
  'offscreen.worker.role': 'story-play',
};

/** One Activity attempt, run through the host's interceptor. */
function activity({
  kind = 'publish',
  attempt = 1,
  maximumAttempts = 3,
  waitedMs = 250,
  headers = {},
  cancellation,
  scheduleToClose = 0,
  scheduledAgoMs = waitedMs,
} = {}) {
  const controller = new AbortController();
  const ctx = {
    info: {
      activityType: kind,
      activityId: '7',
      attempt,
      workflowExecution: { workflowId: 'wf-1', runId: 'run-1' },
      currentAttemptScheduledTimestampMs: Date.now() - waitedMs,
      scheduledTimestampMs: Date.now() - scheduledAgoMs,
      scheduleToCloseTimeoutMs: scheduleToClose,
      retryPolicy: {
        maximumAttempts,
        initialInterval: 1_000,
        backoffCoefficient: 2,
        maximumInterval: 100_000,
      },
    },
    cancellationSignal: controller.signal,
    cancellationDetails: cancellation,
  };
  const { inbound } = execute(ctx);
  return (run) => {
    if (cancellation) {
      controller.abort();
    }
    return inbound.execute({ args: [], headers }, run);
  };
}

async function points(name) {
  const { resourceMetrics } = await reader.collect();
  const found = resourceMetrics.scopeMetrics
    .filter((scope) => scope.scope.name === 'offscreen.worker')
    .flatMap((scope) => scope.metrics)
    .find((metric) => metric.descriptor.name === name);
  return found?.dataPoints ?? [];
}

/** [outcome, count] pairs, sorted by outcome. */
const countBy = (dataPoints, key) =>
  dataPoints
    .map((point) => [point.attributes[key], point.value.count])
    .sort(([a], [b]) => a.localeCompare(b));

test('WRK-38: unit start and end records carry role, source, unit kind, unit identity and attempt', async () => {
  records.length = 0;
  await activity({ attempt: 2 })(async () => 'done');
  const units = records.filter(({ msg }) => msg.startsWith('activity '));
  assert.equal(units.length, 2);
  for (const record of units) {
    assert.deepEqual(
      {
        activity: record.activity,
        role: record.role,
        system: record.system,
        source: record.source,
        unitId: record.unitId,
        attempt: record.attempt,
      },
      {
        activity: 'publish',
        role: 'story-play',
        system: 'temporal',
        source: 'story-play-queue',
        unitId: 'wf-1/run-1/7',
        attempt: 2,
      },
    );
  }
});

test('WRK-39 WRK-13: units are counted by outcome, a failure ending its retries as dead-lettered', async () => {
  const fail = (error) => async () => {
    throw error;
  };
  await activity({ kind: 'outcomes' })(async () => 'done');
  await assert.rejects(
    activity({ kind: 'outcomes', attempt: 1 })(fail(new Error('again'))),
  );
  await assert.rejects(
    activity({ kind: 'outcomes', attempt: 3 })(fail(new Error('last'))),
  );
  await assert.rejects(
    activity({ kind: 'outcomes', attempt: 1 })(
      fail(ApplicationFailure.nonRetryable('never')),
    ),
  );
  await assert.rejects(
    activity({ kind: 'outcomes', maximumAttempts: 0, attempt: 9 })(
      fail(new Error('unbounded')),
    ),
  );
  // Schedule-to-close: 60 s, 55 s gone. After attempt 2 the backoff is 2 s, in time; after
  // attempt 4 it is 8 s, past the deadline, so the retries end.
  await assert.rejects(
    activity({
      kind: 'outcomes',
      attempt: 2,
      maximumAttempts: 0,
      scheduleToClose: 60_000,
      scheduledAgoMs: 55_000,
    })(fail(new Error('in time'))),
  );
  await assert.rejects(
    activity({
      kind: 'outcomes',
      attempt: 4,
      maximumAttempts: 0,
      scheduleToClose: 60_000,
      scheduledAgoMs: 55_000,
    })(fail(new Error('too late'))),
  );
  const ended = (await points('messaging.process.duration')).filter(
    (point) => point.attributes['offscreen.worker.unit.kind'] === 'outcomes',
  );
  assert.deepEqual(countBy(ended, 'offscreen.worker.outcome'), [
    ['completed', 1],
    ['dead_lettered', 3],
    ['retried', 3],
  ]);
  for (const point of ended) {
    assert.equal(
      point.attributes['messaging.system'],
      SOURCE['messaging.system'],
    );
    assert.equal(point.attributes['offscreen.worker.role'], 'story-play');
    assert.equal(
      point.attributes['messaging.destination.name'],
      'story-play-queue',
    );
  }
});

test('WRK-39: in-flight units, and how long each waited before starting', async () => {
  const inFlight = async () =>
    (await points('offscreen.worker.unit.active')).find(
      (point) => point.attributes['offscreen.worker.unit.kind'] === 'flight',
    )?.value;
  let during;
  await activity({ kind: 'flight', waitedMs: 2_000 })(async () => {
    during = await inFlight();
  });
  assert.equal(during, 1);
  assert.equal(await inFlight(), 0);
  const [waited] = (await points('offscreen.worker.unit.wait.duration')).filter(
    (point) => point.attributes['offscreen.worker.unit.kind'] === 'flight',
  );
  assert.deepEqual(waited.attributes, {
    ...SOURCE,
    'offscreen.worker.unit.kind': 'flight',
  });
  assert.ok(waited.value.min >= 2 && waited.value.max < 3);
});

test('WRK-13 WRK-40: a drain stops a unit as a retryable failure; only a requested cancellation is cancelled', async () => {
  const cancelled = async () => {
    throw new CancelledFailure('cancelled');
  };
  const details = (fields) => new ActivityCancellationDetails(fields);
  // As the SDK reports them: a drain, a reset and a pause are retryable failures.
  await assert.rejects(
    activity({
      kind: 'stops',
      cancellation: details({ workerShutdown: true }),
    })(cancelled),
  );
  await assert.rejects(
    activity({
      kind: 'stops',
      attempt: 3,
      cancellation: details({ workerShutdown: true }),
    })(cancelled),
  );
  await assert.rejects(
    activity({ kind: 'stops', cancellation: details({ paused: true }) })(
      cancelled,
    ),
  );
  await assert.rejects(
    activity({
      kind: 'stops',
      cancellation: details({ cancelRequested: true }),
    })(cancelled),
  );
  // A requested cancellation that the Activity does not honour is its failure.
  await assert.rejects(
    activity({
      kind: 'stops',
      cancellation: details({ cancelRequested: true }),
    })(async () => {
      throw new Error('ignored the cancellation');
    }),
  );
  const [stopped] = (
    await points('offscreen.worker.drain.units_stopped')
  ).filter(
    (point) => point.attributes['offscreen.worker.unit.kind'] === 'stops',
  );
  assert.equal(stopped.value, 2);
  const ended = (await points('messaging.process.duration')).filter(
    (point) => point.attributes['offscreen.worker.unit.kind'] === 'stops',
  );
  assert.deepEqual(countBy(ended, 'offscreen.worker.outcome'), [
    ['cancelled', 1],
    ['dead_lettered', 1],
    ['retried', 3],
  ]);
});

test('WRK-39: durations are bucketed finely enough to read units under five seconds', async () => {
  const [point] = (await points('messaging.process.duration')).filter(
    (candidate) =>
      candidate.attributes['offscreen.worker.unit.kind'] === 'outcomes',
  );
  assert.ok(point.value.buckets.boundaries.includes(0.1));
  assert.ok(point.value.buckets.boundaries.includes(1));
});

test('WRK-42: a unit continues the trace it carries in one span, and runs within it', async () => {
  spans.reset();
  const traceId = '0af7651916cd43dd8448eb211c80319c';
  const parentId = 'b7ad6b7169203331';
  const headers = {
    '_tracer-data': defaultPayloadConverter.toPayload({
      traceparent: `00-${traceId}-${parentId}-01`,
    }),
  };
  let active;
  await activity({ kind: 'traced', headers })(async () => {
    active = trace.getActiveSpan()?.spanContext();
  });
  await assert.rejects(
    activity({ kind: 'traced', attempt: 3 })(async () => {
      throw new Error('secret failure text');
    }),
  );
  const [carried, fresh] = spans.getFinishedSpans();
  assert.equal(carried.spanContext().traceId, traceId);
  assert.equal(carried.parentSpanContext?.spanId, parentId);
  assert.deepEqual(active, carried.spanContext());
  assert.equal(carried.name, 'process story-play-queue');
  assert.deepEqual(carried.attributes, {
    ...SOURCE,
    'offscreen.worker.unit.kind': 'traced',
    'messaging.operation.type': 'process',
    'messaging.message.id': 'wf-1/run-1/7',
    'offscreen.worker.unit.attempt': 1,
    'offscreen.worker.outcome': 'completed',
  });
  // Without trace context a unit starts a new trace; a failure carries no text.
  assert.notEqual(fresh.spanContext().traceId, traceId);
  assert.equal(fresh.parentSpanContext, undefined);
  assert.equal(fresh.attributes['offscreen.worker.outcome'], 'dead_lettered');
  assert.deepEqual(fresh.status, { code: 2 });
  assert.deepEqual(fresh.events, []);
});

test.todo(
  'WRK-54 WRK-55: the role starts agent tracing and its Activities reach the tracer',
);
test.todo(
  'WRK-59: a Workflow passes the trace context it was started with on to each Activity it schedules',
);

test('WRK-37 WRK-38: the queue records the start and the end of each unit it runs', async () => {
  records.length = 0;
  const { inbound } = execute({
    info: {
      activityType: 'attemptRun',
      activityId: '7',
      attempt: 1,
      workflowExecution: { workflowId: 'wf-1', runId: 'run-1' },
      currentAttemptScheduledTimestampMs: Date.now(),
      scheduledTimestampMs: Date.now(),
      scheduleToCloseTimeoutMs: 0,
      retryPolicy: { maximumAttempts: 3 },
    },
  });
  await inbound.execute({ args: [], headers: {} }, async () => 'done');
  await assert.rejects(
    inbound.execute({ args: [], headers: {} }, async () => {
      throw new Error('secret-unit-error');
    }),
  );
  const units = records.filter(({ msg }) => msg.startsWith('activity '));
  assert.deepEqual(
    units.map(({ level, msg, activity: kind, unitId }) => [
      level,
      msg,
      kind,
      unitId,
    ]),
    [
      ['info', 'activity started', 'attemptRun', 'wf-1/run-1/7'],
      ['info', 'activity completed', 'attemptRun', 'wf-1/run-1/7'],
      ['info', 'activity started', 'attemptRun', 'wf-1/run-1/7'],
      ['error', 'activity failed', 'attemptRun', 'wf-1/run-1/7'],
    ],
  );
  assert.equal(typeof units[1].durationMs, 'number');
  assert.doesNotMatch(JSON.stringify(records), /secret-/);
});

const IDENTITY = {
  role: 'story-play',
  system: 'temporal',
  source: 'story-play-queue',
  unitKind: 'publish',
  unitId: 'wf-1/run-1/7',
  attempt: 2,
};
const carried = {
  role: 'story-play',
  system: 'temporal',
  source: 'story-play-queue',
  unitId: 'wf-1/run-1/7',
  attempt: 2,
};

test('WRK-37: unit start and end records carry their level and fields', () => {
  const failed = {
    activity: 'publish',
    durationMs: 3,
    failureCode: 'story_play_activity_failed',
  };
  const written = [
    { activity: 'publish', event: 'started' },
    { activity: 'publish', event: 'completed', durationMs: 1 },
    { activity: 'publish', event: 'cancelled', durationMs: 2 },
    { ...failed, event: 'failed' },
  ].map((record) => toUnitLogRecord(record, IDENTITY));
  const info = (message, fields) => ({
    level: 'info',
    message,
    fields: { activity: 'publish', ...fields, ...carried },
  });
  assert.deepEqual(written, [
    info('activity started'),
    info('activity completed', { durationMs: 1 }),
    info('activity cancelled', { durationMs: 2 }),
    {
      level: 'error',
      message: 'activity failed',
      fields: { ...failed, ...carried },
    },
  ]);
});

test('WRK-37: a unit that returned is recorded at info whatever its outcome fields', () => {
  const held = {
    activity: 'closeFinance',
    durationMs: 4,
    outcome: 'held',
    reason: 'open_incident',
  };
  const pass = { activity: 'reconcile', durationMs: 5, failed: 2, started: 0 };
  assert.deepEqual(
    [held, pass].map((fields) =>
      toUnitLogRecord({ ...fields, event: 'completed' }, IDENTITY),
    ),
    [held, pass].map((fields) => ({
      level: 'info',
      message: 'activity completed',
      fields: { ...fields, ...carried },
    })),
  );
});
