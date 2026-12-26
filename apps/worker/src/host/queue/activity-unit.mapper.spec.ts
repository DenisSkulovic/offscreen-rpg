import assert from 'node:assert/strict';
import { test } from 'vitest';
import { propagation, ROOT_CONTEXT, trace } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import { defaultPayloadConverter } from '@temporalio/common';
import {
  activityContext,
  type ActivityContext,
} from '../../../test/fixtures/activity.js';
import { stub } from '../../../test/fixtures/stub.js';
import {
  readParentContext,
  toActivityUnitIdentity,
  waitedMs,
} from './activity-unit.mapper.js';

propagation.setGlobalPropagator(new W3CTraceContextPropagator());

test('WRK-8 WRK-37: a unit is named by its role, queue, Activity type, Workflow run and attempt', () => {
  assert.deepEqual(
    toActivityUnitIdentity(
      'story-play',
      'queue',
      activityContext({ kind: 'attemptFinish', attempt: 2 }).info,
    ),
    {
      role: 'story-play',
      system: 'temporal',
      source: 'queue',
      unitKind: 'attemptFinish',
      unitId: 'wf-1/run-1/7',
      attempt: 2,
    },
  );
});

test('WRK-8: an Activity outside a Workflow is named by its own ids', () => {
  for (const [activityRunId, unitId] of [
    ['run-9', '7/run-9'],
    [undefined, '7'],
  ] as const) {
    const parts: Partial<ActivityContext['info']> = {
      activityType: 'alone',
      activityId: '7',
      attempt: 1,
    };
    // The SDK leaves both unset or set to nothing, which its types do not spell.
    Reflect.set(parts, 'activityRunId', activityRunId);
    Reflect.set(parts, 'workflowExecution', undefined);
    const info = stub(parts);
    assert.equal(
      toActivityUnitIdentity('story-play', 'queue', info).unitId,
      unitId,
    );
  }
});

test('WRK-39: a unit waited from the scheduling of its current attempt', () => {
  const { info } = activityContext({
    now: 10_000,
    waitedMs: 250,
    scheduledAgoMs: 9_000,
  });
  assert.equal(waitedMs(info, 10_000), 250);
});

const traceId = '0af7651916cd43dd8448eb211c80319c';
const spanId = 'b7ad6b7169203331';

test("WRK-42: the trace a unit carries is read from Temporal's trace header", () => {
  const parent = readParentContext({
    '_tracer-data': defaultPayloadConverter.toPayload({
      traceparent: `00-${traceId}-${spanId}-01`,
    }),
  });
  const carried = trace.getSpanContext(parent);
  assert.equal(carried?.traceId, traceId);
  assert.equal(carried.spanId, spanId);
});

test('WRK-42: an absent or unreadable trace header starts a new trace', () => {
  assert.equal(readParentContext({}), ROOT_CONTEXT);
  assert.equal(
    readParentContext({
      other: defaultPayloadConverter.toPayload({
        traceparent: `00-${traceId}-${spanId}-01`,
      }),
    }),
    ROOT_CONTEXT,
  );
  assert.equal(
    readParentContext({
      '_tracer-data': {
        metadata: { encoding: Buffer.from('unknown/encoding') },
        data: Buffer.from('{'),
      },
    }),
    ROOT_CONTEXT,
  );
});
