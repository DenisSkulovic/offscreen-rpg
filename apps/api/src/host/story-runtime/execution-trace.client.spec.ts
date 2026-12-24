// What the interceptor itself decides, with the active context and the propagator stood in.
// test/integration/request-trace proves it against a real request span and the W3C propagator.
import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import {
  context,
  propagation,
  ROOT_CONTEXT,
  trace,
  type Span,
} from '@opentelemetry/api';
import { defaultPayloadConverter } from '@temporalio/client';
import { stub } from '../../../test/fixtures/stub.js';
import { ExecutionTraceClient } from './execution-trace.client.js';

type Start = Parameters<ExecutionTraceClient['startWithDetails']>;

const TRACEPARENT = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

/** What the interceptor hands on: the start's headers. */
async function startedHeaders() {
  let headers: Start[0]['headers'] = {};
  await new ExecutionTraceClient().startWithDetails(
    stub<Start[0]>({ workflowType: 'attempt', headers: {} }),
    (input) => {
      headers = input.headers;
      return Promise.resolve({ runId: 'r', eagerlyStarted: false });
    },
  );
  return headers;
}

const carried = (headers: Start[0]['headers']) => {
  const header = headers['_tracer-data'];
  return header && defaultPayloadConverter.fromPayload(header);
};

/** The active span, and a propagator that writes what the case says. */
function active(recording: boolean, fields: Record<string, string>) {
  const span = stub<Span>({ isRecording: () => recording });
  const traced = trace.setSpan(ROOT_CONTEXT, span);
  vi.spyOn(context, 'active').mockImplementation(() => traced);
  vi.spyOn(propagation, 'inject').mockImplementation((_context, carrier) => {
    assert.ok(typeof carrier === 'object' && carrier !== null);
    Object.assign(carrier, fields);
  });
}

test('API-69 a start in a recorded span carries its traceparent and nothing else', async () => {
  active(true, {
    traceparent: TRACEPARENT,
    tracestate: 'vendor=SECRET',
    baggage: 'user=SECRET',
  });
  assert.deepEqual(carried(await startedHeaders()), {
    traceparent: TRACEPARENT,
  });
});

test('API-69 a start outside a recorded span carries no trace context', async () => {
  assert.equal(carried(await startedHeaders()), undefined);
  // Outside development the API records no span; a caller's context alone is not carried.
  active(false, { traceparent: TRACEPARENT });
  assert.equal(carried(await startedHeaders()), undefined);
});

test('API-69 a recorded span that the propagator writes nothing for carries nothing', async () => {
  active(true, {});
  assert.deepEqual(await startedHeaders(), {});
});
