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
import { fakeBroker } from '../../../test/fixtures/broker.js';
import { recordingLogger } from '../../../test/fixtures/logger.js';
import { points } from '../../../test/fixtures/metrics.js';
import { UnitObservationService } from '../observation/unit-observation.service.js';
import { AmqpQueueService } from './amqp-queue.service.js';
import type { AmqpQueueSettings, QueueWorkload } from './amqp.types.js';

const spans = new InMemorySpanExporter();
trace.setGlobalTracerProvider(
  new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(spans)] }),
);
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
propagation.setGlobalPropagator(new W3CTraceContextPropagator());

const BODY = '{"id":"u1"}';

interface Given extends Partial<QueueWorkload> {
  readonly settings?: Partial<AmqpQueueSettings>;
}

/** A source over a fake broker; one queue name a case, so that each reads only its own metrics. */
function setup(queue: string, { settings, ...given }: Given = {}) {
  const broker = fakeBroker();
  const log = recordingLogger();
  const reports: string[] = [];
  const source = new AmqpQueueService(
    broker.client,
    new UnitObservationService(log.logger),
    {
      url: 'amqp://broker',
      queue,
      prefetch: 3,
      drainMs: 1000,
      cancelMs: 500,
      ...settings,
    },
    'billing',
  );
  const workload: QueueWorkload = {
    unitKind: 'thing',
    findUnitId: (body) => (body.toString() === BODY ? 'u1' : undefined),
    settle: () => Promise.resolve(),
    checkDependencies: () => Promise.resolve(),
    report: (message) => void reports.push(message),
    ...given,
  };
  return { broker, log, reports, source, workload };
}

/** The same source, open and taking messages. */
async function taking(queue: string, given: Given = {}) {
  const found = setup(queue, given);
  await found.source.open(found.workload);
  const ended = found.source.takeUnits();
  ended.catch(() => undefined);
  await settled();
  return { ...found, ended };
}

const settled = () => new Promise((resolve) => setImmediate(resolve));

const outcomes = async (queue: string) =>
  (await points('messaging.process.duration', queue)).map(
    ({ attributes }) => attributes['offscreen.worker.outcome'],
  );

test('WRK-103: it takes nothing until asked, then as many messages at once as its cap', async () => {
  const { broker, source, workload } = setup('cap');
  await source.open(workload);
  assert.deepEqual(broker.events, ['connect amqp://broker', 'prefetch 3']);

  const ended = source.takeUnits();
  await settled();

  assert.equal(broker.events.at(-1), 'consume cap');
  assert.equal(source.state(), 'RUNNING');
  assert.equal(await source.isServing(1), true);
  source.shutdown();
  await ended;
});

test('WRK-7 WRK-103: a message is acknowledged only after its handler returned', async () => {
  let finish: () => void = () => undefined;
  const { broker, log } = await taking('ack', {
    settle: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  broker.deliver(BODY);
  await settled();
  assert.ok(!broker.events.includes('ack 1'));

  finish();
  await settled();

  assert.equal(broker.events.at(-1), 'ack 1');
  assert.deepEqual(await outcomes('ack'), ['completed']);
  const { role, system, source, unitId, attempt, activity } =
    log.records().at(-1) ?? {};
  assert.deepEqual(
    { role, system, source, unitId, attempt, activity },
    {
      role: 'billing',
      system: 'rabbitmq',
      source: 'ack',
      unitId: 'u1',
      attempt: 1,
      activity: 'thing',
    },
  );
});

test('WRK-42: a unit continues the trace that its message carries', async () => {
  spans.reset();
  const { broker } = await taking('trace');
  const traceId = 'a'.repeat(32);
  broker.deliver(BODY, { traceparent: `00-${traceId}-${'b'.repeat(16)}-01` });
  await settled();

  assert.deepEqual(
    spans.getFinishedSpans().map((span) => span.spanContext().traceId),
    [traceId],
  );
});

test('WRK-104: a message without a unit is rejected, not returned, and counted', async () => {
  const { broker, reports } = await taking('unreadable');
  broker.deliver('nonsense');
  await settled();

  assert.equal(broker.events.at(-1), 'reject 1 drop');
  assert.deepEqual(reports, ['rabbitmq message rejected']);
  const counted = await points('offscreen.worker.unit.unstarted', 'unreadable');
  assert.deepEqual(
    counted.map(({ value }) => value),
    [1],
  );
});

test.each([
  { headers: {}, attempt: 1, outcome: 'retried' },
  { headers: { 'x-delivery-count': 4 }, attempt: 5, outcome: 'retried' },
  { headers: { 'x-delivery-count': 5 }, attempt: 6, outcome: 'dead_lettered' },
])(
  'WRK-104 WRK-13: a message whose handler throws is returned, attempt $attempt counted as $outcome',
  async ({ headers, attempt, outcome }) => {
    const { broker, log } = await taking(`thrown${String(attempt)}`, {
      settle: () => Promise.reject(new Error('secret-canary')),
    });
    broker.deliver(BODY, headers);
    await settled();

    assert.equal(broker.events.at(-1), 'reject 1 requeue');
    assert.deepEqual(await outcomes(`thrown${String(attempt)}`), [outcome]);
    assert.equal(log.records().at(-1)?.attempt, attempt);
    assert.doesNotMatch(log.lines.join(''), /secret-canary/);
  },
);

test('WRK-109 WRK-15: a failure with a dependency gone stops intake until it answers', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  let up = false;
  const { broker, reports, source } = await taking('paused', {
    settle: () => Promise.reject(new Error('lost')),
    checkDependencies: () =>
      up ? Promise.resolve() : Promise.reject(new Error('gone')),
  });
  broker.deliver(BODY);
  broker.deliver(BODY);
  await settled();

  assert.deepEqual(broker.events.slice(-3), [
    'cancel c1',
    'reject 1 requeue',
    'reject 2 requeue',
  ]);
  assert.equal(await source.isServing(1), false);
  assert.equal(source.state(), 'RUNNING');
  await vi.advanceTimersByTimeAsync(5000);
  assert.ok(!broker.events.slice(-3).includes('consume paused'));

  up = true;
  await vi.advanceTimersByTimeAsync(5000);

  assert.equal(broker.events.at(-1), 'consume paused');
  assert.equal(await source.isServing(1), true);
  assert.deepEqual(reports, [
    'rabbitmq intake paused',
    'rabbitmq intake resumed',
  ]);
});

test('WRK-106: a lost connection is not ready, and takes messages again once back', async () => {
  const { broker, reports, source } = await taking('lost');
  broker.lose();

  assert.equal(await source.isServing(1), false);
  assert.equal(source.state(), 'RUNNING');

  await broker.restore();

  assert.equal(broker.events.at(-1), 'consume lost');
  assert.equal(await source.isServing(1), true);
  assert.deepEqual(reports, [
    'rabbitmq connection lost',
    'rabbitmq connection restored',
  ]);
});

test.each([
  { how: 'cancels its consumer', end: 'cancelledByBroker' },
  { how: 'closes its channel', end: 'channelClosedByBroker' },
] as const)(
  'WRK-106 WRK-25: a broker that $how fails the source',
  async ({ how, end }) => {
    const { broker, source, ended } = await taking(how);
    broker[end]();

    await assert.rejects(ended);
    assert.equal(source.state(), 'FAILED');
    assert.equal(await source.isServing(1), false);
  },
);

test('WRK-25: a delivery that cannot be handled fails the source, and leaves its message', async () => {
  const { broker, source, ended } = await taking('broken', {
    findUnitId: () => {
      throw new Error('broken');
    },
  });
  broker.deliver(BODY);

  await assert.rejects(ended, /could not be handled/);
  assert.equal(source.state(), 'FAILED');
  assert.ok(!broker.events.some((event) => /^(ack|reject) /.test(event)));
});

test('WRK-106: a connection lost while consuming is asked of a set-up leaves the source going', async () => {
  const { broker, source } = await taking('lost-in-set-up');
  broker.lose();
  await broker.restoreAndLoseDuringConsume();

  assert.equal(source.state(), 'RUNNING');
  assert.equal(await source.isServing(1), false);

  await broker.restore();

  assert.equal(broker.events.at(-1), 'consume lost-in-set-up');
  assert.equal(await source.isServing(1), true);
});

test('WRK-107: a delivery that follows a stop starts no unit and stays unanswered', async () => {
  const settle = vi.fn(() => Promise.resolve());
  const { broker, source, workload } = setup('late', { settle });
  await source.open(workload);
  broker.holdConsume();
  const ended = source.takeUnits();
  source.shutdown();
  await ended;

  broker.deliver(BODY);
  await settled();

  assert.equal(settle.mock.calls.length, 0);
  assert.ok(!broker.events.some((event) => /^(ack|reject) /.test(event)));
});

test('WRK-107: a shutdown cancels the consumer and ends once the messages in hand are settled', async () => {
  let finish: () => void = () => undefined;
  const { broker, source, ended } = await taking('drain', {
    settle: () =>
      new Promise((resolve) => {
        finish = resolve;
      }),
  });
  broker.deliver(BODY);
  let over = false;
  const watched = ended.then(() => {
    over = true;
  });

  source.shutdown();
  await settled();
  assert.equal(broker.events.at(-1), 'cancel c1');
  assert.equal(over, false);
  assert.equal(source.state(), 'STOPPING');

  finish();
  await watched;

  assert.equal(broker.events.at(-1), 'ack 1');
  assert.equal(source.state(), 'STOPPED');
  await source.close();
  // The channel first: its close travels behind the acknowledgements, and the connection's may not.
  assert.deepEqual(broker.events.slice(-2), [
    'channel closed',
    'connection closed',
  ]);
});

test('WRK-107 WRK-21: at the deadline and the cancellation time, what is left stays unacknowledged', async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  onTestFinished(() => void vi.useRealTimers());
  const { broker, source, ended } = await taking('cut', {
    settle: () => new Promise(() => undefined),
  });
  broker.deliver(BODY);
  source.shutdown();
  const failures: unknown[] = [];
  void ended.catch((error: unknown) => failures.push(error));

  await vi.advanceTimersByTimeAsync(1499);
  assert.equal(failures.length, 0);
  await vi.advanceTimersByTimeAsync(1);

  assert.equal(failures.length, 1);
  assert.equal(broker.events.at(-1), 'channel closed');
  assert.ok(!broker.events.some((event) => /^(ack|reject) /.test(event)));
  const stopped = await points('offscreen.worker.drain.units_stopped', 'cut');
  assert.deepEqual(
    stopped.map(({ value }) => value),
    [1],
  );
});

test('WRK-40: its cap, state and connection are reported, and its drain', async () => {
  const { source } = await taking('figures');
  source.recordDrain(1500);

  const [limit] = await points('offscreen.worker.unit.limit', 'figures');
  assert.equal(limit?.value, 3);
  const [connected] = await points(
    'offscreen.worker.source.connected',
    'figures',
  );
  assert.equal(connected?.value, 1);
  const drain = await points('offscreen.worker.drain.duration', 'figures');
  assert.equal(drain.length, 1);
});
