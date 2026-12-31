import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import {
  context,
  propagation,
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
} from '@opentelemetry/api';
import { AsyncLocalStorageContextManager } from '@opentelemetry/context-async-hooks';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import {
  BasicTracerProvider,
  InMemorySpanExporter,
  SimpleSpanProcessor,
} from '@opentelemetry/sdk-trace-base';
import { recordingLogger } from '../../../../test/fixtures/logger.js';
import { metric, points } from '../../../../test/fixtures/metrics.js';
import { UnitObservationService } from './unit-observation.service.js';
import type { Unit, UnitEnd } from './unit.types.js';

const spans = new InMemorySpanExporter();
trace.setGlobalTracerProvider(
  new BasicTracerProvider({ spanProcessors: [new SimpleSpanProcessor(spans)] }),
);
context.setGlobalContextManager(new AsyncLocalStorageContextManager().enable());
propagation.setGlobalPropagator(new W3CTraceContextPropagator());

const { logger, lines, records } = recordingLogger();
const observations = new UnitObservationService(logger);

/** One source a case, so that each case reads only its own points. */
const source = (name: string) => ({
  role: 'story-play',
  system: 'temporal',
  source: name,
});
const labels = (name: string, kind?: string) => ({
  'messaging.system': 'temporal',
  'messaging.destination.name': name,
  'offscreen.worker.role': 'story-play',
  ...(kind !== undefined && { 'offscreen.worker.unit.kind': kind }),
});

function unit<T>(
  name: string,
  run: () => Promise<T>,
  given: Partial<Unit<T>> & { readonly end?: UnitEnd } = {},
): Unit<T> {
  const { end = { outcome: 'retried', drainStopped: false }, ...more } = given;
  return {
    identity: {
      ...source(name),
      unitKind: 'publish',
      unitId: 'wf-1/run-1/7',
      attempt: 2,
    },
    parent: ROOT_CONTEXT,
    run,
    classify: () => end,
    ...more,
  };
}

const fail = (error: unknown) => () =>
  Promise.reject(error instanceof Error ? error : new Error(String(error)));

const value = async (name: string, of: string) =>
  (await points(name, of)).map((point) => point.value);

test('WRK-37: a unit is recorded as it starts and as it ends, with its identity and time', async () => {
  let now = 1_000;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  lines.length = 0;
  const result = await observations.observe(
    unit('records', () => {
      now += 12.6;
      return Promise.resolve('done');
    }),
  );
  assert.equal(result, 'done');
  const identity = {
    activity: 'publish',
    role: 'story-play',
    system: 'temporal',
    source: 'records',
    unitId: 'wf-1/run-1/7',
    attempt: 2,
  };
  const [started, ended] = records();
  assert.equal(records().length, 2);
  assert.equal(started?.msg, 'activity started');
  assert.equal(started.level, 'info');
  assert.equal(ended?.msg, 'activity completed');
  assert.equal(ended.durationMs, 13);
  for (const record of [started, ended]) {
    for (const [field, expected] of Object.entries(identity)) {
      assert.equal(record[field], expected);
    }
  }
});

test('WRK-35 WRK-37: a failed unit is recorded at error without anything from its error, which is passed on', async () => {
  lines.length = 0;
  const error = new Error('secret-unit-error');
  await assert.rejects(
    observations.observe(unit('failure', fail(error))),
    (thrown) => thrown === error,
  );
  assert.deepEqual(
    records().map(({ level, msg }) => [level, msg]),
    [
      ['info', 'activity started'],
      ['error', 'activity failed'],
    ],
  );
  assert.doesNotMatch(lines.join(''), /secret-/);
});

test('WRK-92: a deferred unit is recorded at info under its own message and its span is no error', async () => {
  spans.reset();
  lines.length = 0;
  await assert.rejects(
    observations.observe(
      unit('deferred', fail('not ready'), {
        end: { outcome: 'deferred', drainStopped: false },
      }),
    ),
  );
  assert.deepEqual(
    records().map(({ level, msg }) => [level, msg]),
    [
      ['info', 'activity started'],
      ['info', 'activity deferred'],
    ],
  );
  const [span] = spans.getFinishedSpans();
  assert.equal(span?.attributes['offscreen.worker.outcome'], 'deferred');
  assert.equal(span.status.code, SpanStatusCode.UNSET);
});

test('WRK-13 WRK-39: units are counted and timed by outcome, and only a drain counts as stopped', async () => {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  const run = () => {
    now += 2_000;
    return Promise.resolve();
  };
  await observations.observe(unit('outcomes', run));
  for (const outcome of ['cancelled', 'retried', 'dead_lettered'] as const) {
    await assert.rejects(
      observations.observe(
        unit('outcomes', fail('x'), {
          end: { outcome, drainStopped: false },
        }),
      ),
    );
  }
  assert.deepEqual(
    (await points('messaging.process.duration', 'outcomes')).map(
      ({ attributes }) => attributes,
    ),
    ['completed', 'cancelled', 'retried', 'dead_lettered'].map((outcome) => ({
      ...labels('outcomes', 'publish'),
      'offscreen.worker.outcome': outcome,
    })),
  );
  assert.deepEqual(
    await value('offscreen.worker.drain.units_stopped', 'outcomes'),
    [],
  );
  await assert.rejects(
    observations.observe(
      unit('outcomes', fail('x'), {
        end: { outcome: 'retried', drainStopped: true },
      }),
    ),
  );
  const [stopped] = await points(
    'offscreen.worker.drain.units_stopped',
    'outcomes',
  );
  assert.deepEqual(stopped?.attributes, labels('outcomes', 'publish'));
  assert.equal(stopped.value, 1);
});

test('WRK-39: durations are recorded in seconds, bucketed finely enough to read units under five', async () => {
  let now = 0;
  vi.spyOn(performance, 'now').mockImplementation(() => now);
  await observations.observe(
    unit('duration', () => {
      now += 1_500;
      return Promise.resolve();
    }),
  );
  const [point] = await points('messaging.process.duration', 'duration');
  const found = await metric('messaging.process.duration');
  assert.equal(found?.descriptor.unit, 's');
  const recorded = JSON.parse(JSON.stringify(point?.value)) as unknown;
  assert.match(
    JSON.stringify(recorded),
    /"boundaries":\[0\.005,0\.01,0\.025,0\.05,0\.1,0\.25,0\.5,1,2\.5,5,10,30,60,120,300,600\]/,
  );
  assert.match(JSON.stringify(recorded), /"min":1\.5,"max":1\.5/);
});

test('WRK-39: in-flight units, and how long each waited before starting', async () => {
  let during: unknown;
  await observations.observe(
    unit(
      'flight',
      async () => {
        during = await value('offscreen.worker.unit.active', 'flight');
      },
      { waitedMs: 2_000 },
    ),
  );
  assert.deepEqual(during, [1]);
  assert.deepEqual(await value('offscreen.worker.unit.active', 'flight'), [0]);
  await assert.rejects(observations.observe(unit('flight', fail('x'))));
  assert.deepEqual(await value('offscreen.worker.unit.active', 'flight'), [0]);
  const [waited] = await points(
    'offscreen.worker.unit.wait.duration',
    'flight',
  );
  assert.deepEqual(waited?.attributes, labels('flight', 'publish'));
  assert.match(JSON.stringify(waited.value), /"min":2,"max":2,"sum":2,/);
  assert.match(JSON.stringify(waited.value), /"count":1/);
});

test('WRK-39: a wait the clocks make negative counts as none', async () => {
  await observations.observe(
    unit('skew', () => Promise.resolve(), { waitedMs: -500 }),
  );
  const [waited] = await points('offscreen.worker.unit.wait.duration', 'skew');
  assert.match(JSON.stringify(waited?.value), /"sum":0,/);
});

test('WRK-42: a unit continues the trace it carries in one span, and runs within it', async () => {
  spans.reset();
  const traceId = '0af7651916cd43dd8448eb211c80319c';
  const parentId = 'b7ad6b7169203331';
  const parent = propagation.extract(ROOT_CONTEXT, {
    traceparent: `00-${traceId}-${parentId}-01`,
  });
  let active;
  await observations.observe(
    unit(
      'traced',
      () => {
        active = trace.getActiveSpan()?.spanContext();
        return Promise.resolve();
      },
      { parent },
    ),
  );
  await assert.rejects(
    observations.observe(
      unit('traced', fail('secret failure text'), {
        end: { outcome: 'dead_lettered', drainStopped: false },
      }),
    ),
  );
  const [carried, fresh] = spans.getFinishedSpans();
  assert.ok(carried && fresh);
  assert.equal(spans.getFinishedSpans().length, 2);
  assert.equal(carried.spanContext().traceId, traceId);
  assert.equal(carried.parentSpanContext?.spanId, parentId);
  assert.deepEqual(active, carried.spanContext());
  assert.equal(carried.name, 'process traced');
  assert.equal(carried.kind, SpanKind.CONSUMER);
  assert.deepEqual(carried.attributes, {
    ...labels('traced', 'publish'),
    'messaging.operation.type': 'process',
    'messaging.message.id': 'wf-1/run-1/7',
    'offscreen.worker.unit.attempt': 2,
    'offscreen.worker.outcome': 'completed',
  });
  assert.deepEqual(carried.status, { code: 0 });
  // Without trace context a unit starts a new trace; a failure carries no text.
  assert.notEqual(fresh.spanContext().traceId, traceId);
  assert.equal(fresh.parentSpanContext, undefined);
  assert.equal(fresh.attributes['offscreen.worker.outcome'], 'dead_lettered');
  assert.deepEqual(fresh.status, { code: 2 });
  assert.deepEqual(fresh.events, []);
});

test('WRK-42: only a retried or dead-lettered unit marks its span as an error', async () => {
  spans.reset();
  for (const outcome of ['cancelled', 'retried'] as const) {
    await assert.rejects(
      observations.observe(
        unit('status', fail('x'), {
          end: { outcome, drainStopped: false },
        }),
      ),
    );
  }
  assert.deepEqual(
    spans.getFinishedSpans().map(({ status }) => status.code),
    [0, 2],
  );
});

test('WRK-39 WRK-40: a source reports its cap, its state and whether its transport serves', async () => {
  let state = 'RUNNING';
  let serving = () => Promise.resolve(true);
  observations.watchSource({
    ...source('watched'),
    limit: 7,
    state: () => state,
    connected: () => serving(),
  });
  const [limit] = await points('offscreen.worker.unit.limit', 'watched');
  assert.deepEqual([limit?.attributes, limit?.value], [labels('watched'), 7]);
  const states = async () =>
    (await points('offscreen.worker.source.state', 'watched')).map(
      ({ attributes, value: at }) => [
        attributes['offscreen.worker.source.state'],
        at,
      ],
    );
  assert.deepEqual(await states(), [['RUNNING', 1]]);
  state = 'STOPPED';
  assert.ok((await states()).some(([name]) => name === 'STOPPED'));
  const connected = () => value('offscreen.worker.source.connected', 'watched');
  assert.deepEqual(await connected(), [1]);
  serving = () => Promise.resolve(false);
  assert.deepEqual(await connected(), [0]);
  serving = () => Promise.resolve(true);
  assert.deepEqual(await connected(), [1]);
  serving = () => Promise.reject(new Error('unreachable'));
  assert.deepEqual(await connected(), [0]);
});

test('WRK-40: a drain is recorded in seconds under its source', async () => {
  observations.recordDrain(source('drained'), 50);
  const [drain] = await points('offscreen.worker.drain.duration', 'drained');
  assert.deepEqual(drain?.attributes, labels('drained'));
  assert.match(JSON.stringify(drain.value), /"min":0\.05,"max":0\.05/);
  assert.match(JSON.stringify(drain.value), /"count":1/);
});

test('WRK-13: units the source could not run are counted by unit kind, unknown where it has no name', async () => {
  observations.countUnrunnable(source('unstarted'), 'publish', 2);
  observations.countUnrunnable(source('unstarted'), undefined, 1);
  observations.countUnrunnable(source('unstarted'), 7, 1);
  assert.deepEqual(
    (await points('offscreen.worker.unit.unstarted', 'unstarted')).map(
      (point) => [point.attributes, point.value],
    ),
    [
      [labels('unstarted', 'publish'), 2],
      [labels('unstarted', 'unknown'), 2],
    ],
  );
});
