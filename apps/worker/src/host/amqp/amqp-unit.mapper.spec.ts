import assert from 'node:assert/strict';
import { test } from 'vitest';
import { propagation, ROOT_CONTEXT, trace } from '@opentelemetry/api';
import { W3CTraceContextPropagator } from '@opentelemetry/core';
import {
  readMessageContext,
  toMessageUnitIdentity,
} from './amqp-unit.mapper.js';

propagation.setGlobalPropagator(new W3CTraceContextPropagator());

const message = (headers?: Record<string, unknown>) => ({
  content: Buffer.alloc(0),
  fields: { deliveryTag: 1 },
  properties: { headers },
});

test('WRK-42: a message’s headers give the trace it continues, and none without them', () => {
  const traceId = 'c'.repeat(32);
  const carried = readMessageContext(
    message({ traceparent: `00-${traceId}-${'d'.repeat(16)}-01` }),
  );

  assert.equal(trace.getSpanContext(carried)?.traceId, traceId);
  assert.equal(readMessageContext(message()), ROOT_CONTEXT);
});

test('WRK-37: a message is a unit of its source, with its kind, id and attempt', () => {
  const source = { role: 'billing', system: 'rabbitmq', source: 'queue' };

  assert.deepEqual(
    toMessageUnitIdentity(
      source,
      { kind: 'thing', id: 'u1' },
      message({ 'x-delivery-count': 1 }),
    ),
    { ...source, unitKind: 'thing', unitId: 'u1', attempt: 2 },
  );
});
