import assert from 'node:assert/strict';
import { onTestFinished, test, vi } from 'vitest';
import { context, propagation, trace } from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import {
  CancelledFailure,
  defaultPayloadConverter,
  type Headers,
} from '@temporalio/common';
import {
  activityContext,
  type Attempt,
} from '../../../test/fixtures/activity.js';
import { recordingLogger } from '../../../test/fixtures/logger.js';
import { points } from '../../../test/fixtures/metrics.js';
import { settings } from '../../../test/fixtures/settings.js';
import { fakeSdk } from '../../../test/fixtures/temporal.js';
import type { WorkerConfig } from '../../config/env.schema.js';
import { UnitObservationService } from './observation/unit-observation.service.js';
import { TaskQueueService } from './task-queue.service.js';
import type { HostedRole } from './task-queue.types.js';

const spans = new InMemorySpanExporter();
trace.setGlobalTracerProvider(
  new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(spans)] }),
);
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
propagation.setGlobalPropagator(new W3CTraceContextPropagator());

const role: HostedRole = {
  activities: {},
  dataConverter: { payloadConverterPath: '/converter' },
  workflowsPath: '/workflows',
  start: () => Promise.resolve(),
  checkReady: () => undefined,
  close: () => Promise.resolve(),
};

/** A queue over the fake SDK; one queue name a case, so that each reads only its own metrics. */
function queueOf(name: string, given: Partial<WorkerConfig> = {}) {
  const sdk = fakeSdk();
  const log = recordingLogger();
  const queue = new TaskQueueService(
    sdk.client,
    new UnitObservationService(log.logger),
    settings({ TEMPORAL_TASK_QUEUE: name, ...given }),
  );
  return { sdk, queue, log };
}

/** One Activity attempt, run through the interceptor the queue hands to the Worker. */
async function opened(name: string) {
  const found = queueOf(name);
  await found.queue.open(role);
  const factory = found.sdk.options()?.interceptors?.activity?.[0];
  assert.ok(factory);
  const activity =
    (attempt: Attempt = {}, headers: Headers = {}) =>
    (run: () => Promise<unknown>) => {
      const execute = factory(activityContext(attempt)).inbound?.execute;
      assert.ok(execute);
      return execute({ args: [], headers }, run);
    };
  return { ...found, activity };
}

test('WRK-46: nothing is asked of a queue that is not open', async () => {
  const { queue, sdk } = queueOf('closed');
  const notOpen = { message: 'The task queue is not open' };
  assert.throws(() => queue.runWorker(), notOpen);
  assert.throws(() => {
    queue.shutdown();
  }, notOpen);
  assert.throws(() => queue.state(), notOpen);
  await assert.rejects(queue.isServing(1), notOpen);
  await queue.close();
  assert.deepEqual(sdk.events, []);
});

// A change to the versioning options is repeated in `pinnedTo` of Story Play's durable harness
// (packages/domain/story-play/test/fixtures/durable-harness.ts), which cannot import this app.
test('WRK-46 WRK-47 WRK-48: the source polls its queue, pinned to its build, with its caps and drain deadline', async () => {
  for (const bundle of [undefined, '/bundle.js']) {
    const { queue, sdk } = queueOf('queue', {
      ...(bundle !== undefined && { WORKFLOW_BUNDLE_PATH: bundle }),
    });
    await queue.open(role);
    const options = sdk.options();
    assert.ok(options);
    assert.deepEqual(sdk.addresses, [{ address: '127.0.0.1:1' }]);
    assert.equal(options.namespace, 'ns');
    assert.equal(options.taskQueue, 'queue');
    assert.deepEqual(options.workerDeploymentOptions, {
      useWorkerVersioning: true,
      version: { deploymentName: 'deployment', buildId: 'build-1' },
      defaultVersioningBehavior: 'PINNED',
    });
    assert.equal(options.maxConcurrentActivityTaskExecutions, 7);
    assert.equal(options.maxConcurrentWorkflowTaskExecutions, 9);
    assert.equal(options.shutdownGraceTime, 1234);
    assert.equal(options.shutdownForceTime, 1334);
    assert.equal(options.dataConverter, role.dataConverter);
    assert.equal(options.activities, role.activities);
    assert.equal(options.interceptors?.activity?.length, 1);
    assert.ok(options.connection);
    if (bundle === undefined) {
      assert.equal(options.workflowsPath, '/workflows');
      assert.equal(options.workflowBundle, undefined);
    } else {
      assert.deepEqual(options.workflowBundle, { codePath: bundle });
      assert.equal(options.workflowsPath, undefined);
    }
  }
});

test('WRK-19 WRK-22: an open queue polls when run, drains when asked and then closes its connection', async () => {
  const { queue, sdk } = queueOf('life');
  await queue.open(role);
  assert.equal(queue.state(), 'INITIALIZED');
  assert.deepEqual(sdk.events, []);
  const running = queue.runWorker();
  assert.equal(queue.state(), 'RUNNING');
  queue.shutdown();
  await running;
  await queue.close();
  assert.deepEqual(sdk.events, ['shutdown requested', 'connection closed']);
});

test('WRK-22: a queue whose Worker never ran leaves its connection, which refuses to close', async () => {
  const { queue, sdk } = queueOf('unrun');
  await queue.open(role);
  await queue.close();
  assert.deepEqual(sdk.events, []);
});

test('WRK-13: what the SDK could not run is counted under this queue', async () => {
  vi.spyOn(process.stderr, 'write').mockImplementation(() => true);
  const { queue, sdk } = queueOf('unrunnable');
  await queue.open(role);
  sdk
    .installed()
    ?.logger?.error('Error while processing ActivityTask.start: x', {
      activityType: 'publish',
    });
  const [counted] = await points(
    'offscreen.worker.unit.unstarted',
    'unrunnable',
  );
  assert.deepEqual(counted?.attributes, {
    'messaging.system': 'temporal',
    'messaging.destination.name': 'unrunnable',
    'offscreen.worker.role': 'story-play',
    'offscreen.worker.unit.kind': 'publish',
  });
  assert.equal(counted.value, 1);
});

test('WRK-39 WRK-40: the source reports its cap, its state and how long its drain took', async () => {
  const { queue } = queueOf('metrics-queue');
  await queue.open(role);
  const labels = {
    'messaging.system': 'temporal',
    'messaging.destination.name': 'metrics-queue',
    'offscreen.worker.role': 'story-play',
  };
  const [limit] = await points('offscreen.worker.unit.limit', 'metrics-queue');
  assert.deepEqual([limit?.attributes, limit?.value], [labels, 7]);
  const [state] = await points(
    'offscreen.worker.source.state',
    'metrics-queue',
  );
  assert.equal(
    state?.attributes['offscreen.worker.source.state'],
    'INITIALIZED',
  );
  queue.recordDrain(50);
  const [drain] = await points(
    'offscreen.worker.drain.duration',
    'metrics-queue',
  );
  assert.deepEqual(drain?.attributes, labels);
  assert.match(JSON.stringify(drain.value), /"min":0\.05,/);
});

test('WRK-40: the source reports whether the Temporal frontend serves it, asked within the readiness bound', async () => {
  vi.spyOn(Date, 'now').mockImplementation(() => 5_000);
  const { queue, sdk } = queueOf('connected-queue', {
    HEALTH_READY_TIMEOUT_MS: 750,
  });
  await queue.open(role);
  const connected = async () =>
    (await points('offscreen.worker.source.connected', 'connected-queue')).map(
      ({ value }) => value,
    );
  assert.deepEqual(await connected(), [1]);
  sdk.setServing(false);
  assert.deepEqual(await connected(), [0]);
  sdk.setServing(true);
  assert.deepEqual(await connected(), [1]);
  assert.deepEqual(sdk.deadlines, [750, 750, 750]);
  assert.equal(await queue.isServing(120), true);
  assert.equal(sdk.deadlines.at(-1), 120);
});

test('WRK-37: the queue records the start and the end of each unit it runs', async () => {
  const { activity, log } = await opened('recorded');
  const attempt = activity({
    kind: 'attemptFinish',
    policy: { maximumAttempts: 3 },
  });
  assert.equal(await attempt(() => Promise.resolve('done')), 'done');
  await assert.rejects(
    attempt(() => Promise.reject(new Error('secret-unit-error'))),
  );
  const units = log.records();
  assert.deepEqual(
    units.map(({ level, msg, activity: kind, unitId }) => [
      level,
      msg,
      kind,
      unitId,
    ]),
    [
      ['info', 'activity started', 'attemptFinish', 'wf-1/run-1/7'],
      ['info', 'activity completed', 'attemptFinish', 'wf-1/run-1/7'],
      ['info', 'activity started', 'attemptFinish', 'wf-1/run-1/7'],
      ['error', 'activity failed', 'attemptFinish', 'wf-1/run-1/7'],
    ],
  );
  assert.equal(typeof units[1]?.durationMs, 'number');
  for (const record of units) {
    assert.deepEqual(
      [record.role, record.system, record.source, record.attempt],
      ['story-play', 'temporal', 'recorded', 1],
    );
  }
  assert.doesNotMatch(log.lines.join(''), /secret-/);
});

test('WRK-13 WRK-39: each unit is observed with its wait, its trace and how it ended', async () => {
  const { activity } = await opened('units');
  spans.reset();
  const traceId = '0af7651916cd43dd8448eb211c80319c';
  const fail = (error: Error) => () => Promise.reject(error);
  await activity(
    { waitedMs: 2_000 },
    {
      '_tracer-data': defaultPayloadConverter.toPayload({
        traceparent: `00-${traceId}-b7ad6b7169203331-01`,
      }),
    },
  )(() => Promise.resolve());
  await assert.rejects(activity({ attempt: 3 })(fail(new Error('last'))));
  await assert.rejects(
    activity({ cancellation: { workerShutdown: true } })(
      fail(new CancelledFailure('cancelled')),
    ),
  );
  await assert.rejects(
    activity({ cancellation: { cancelRequested: true } })(
      fail(new CancelledFailure('cancelled')),
    ),
  );
  assert.equal(spans.getFinishedSpans()[0]?.spanContext().traceId, traceId);
  assert.deepEqual(
    spans
      .getFinishedSpans()
      .map(({ attributes }) => attributes['offscreen.worker.outcome']),
    ['completed', 'dead_lettered', 'retried', 'cancelled'],
  );
  const [waited] = await points('offscreen.worker.unit.wait.duration', 'units');
  const max = /"max":([\d.]+)/.exec(JSON.stringify(waited?.value))?.[1];
  assert.ok(Number(max) >= 2 && Number(max) < 3);
  const [stopped] = await points(
    'offscreen.worker.drain.units_stopped',
    'units',
  );
  assert.equal(stopped?.value, 1);
});

/** The timers of one case, moved by hand, and a count of the heartbeats of its Activity. */
function heartbeats(heartbeatTimeoutMs: number | undefined) {
  vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] });
  onTestFinished(() => {
    vi.useRealTimers();
  });
  const heartbeat = vi.fn<() => void>();
  return { heartbeat, attempt: { heartbeatTimeoutMs, heartbeat } };
}

test.each([
  { limitMs: 30_000, expected: 6 },
  { limitMs: 2_400, expected: 75 },
])(
  'WRK-87: an Activity with a limit of $limitMs ms gets $expected heartbeats in 30 s, and none after it',
  async ({ limitMs, expected }) => {
    const { activity } = await opened(`limit-${String(limitMs)}`);
    const { heartbeat, attempt } = heartbeats(limitMs);
    await activity(attempt)(() => {
      vi.advanceTimersByTime(30_000);
      return Promise.resolve();
    });
    assert.equal(heartbeat.mock.calls.length, expected);
    assert.equal(vi.getTimerCount(), 0, 'the heartbeats end with the handler');
  },
);

test('WRK-87: a handler that fails gets heartbeats until it fails, and its error is passed on', async () => {
  const { activity } = await opened('failed-beats');
  const { heartbeat, attempt } = heartbeats(6_000);
  const thrown = new Error('the work failed');
  await assert.rejects(
    activity(attempt)(() => {
      vi.advanceTimersByTime(3_000);
      return Promise.reject(thrown);
    }),
    (error) => error === thrown,
  );
  assert.equal(heartbeat.mock.calls.length, 3);
  assert.equal(vi.getTimerCount(), 0);
});

test.each([0, undefined])(
  'WRK-88: an Activity whose limit is reported as %s gets no heartbeat',
  async (limitMs) => {
    const { activity } = await opened(`no-limit-${String(limitMs)}`);
    const { heartbeat, attempt } = heartbeats(limitMs);
    // Counted and not run: a heartbeat every 0 ms would never let the clock move on.
    let timers: number | undefined;
    await activity(attempt)(() => {
      timers = vi.getTimerCount();
      return Promise.resolve();
    });
    assert.equal(timers, 0);
    assert.equal(heartbeat.mock.calls.length, 0);
  },
);

test.todo(
  'WRK-59: a Workflow passes the trace context it was started with on to each Activity it schedules',
);
