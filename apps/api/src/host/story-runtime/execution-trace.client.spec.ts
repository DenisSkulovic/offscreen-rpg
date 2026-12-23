// What the interceptor itself decides, with the active context and the propagator stood in.
// test/integration/request-trace proves it against a real request span and the W3C propagator.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import {
  context,
  propagation,
  ROOT_CONTEXT,
  trace,
  type Span,
} from '@opentelemetry/api';
import { defaultPayloadConverter } from '@temporalio/client';
import { stub } from '../../../test/fixtures/stub.js';
import { traceIntoExecutions } from './execution-trace.client.js';

type Start = Parameters<
  NonNullable<typeof traceIntoExecutions.startWithDetails>
>;

const TRACEPARENT = '00-4bf92f3577b34da6a3ce929d0e0e4736-00f067aa0ba902b7-01';

/** What `traceIntoExecutions` hands on: the start's headers. */
async function startedHeaders() {
  let headers: Start[0]['headers'] = {};
  await traceIntoExecutions.startWithDetails?.(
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
function active(
  t: TestContext,
  recording: boolean,
  fields: Record<string, string>,
) {
  const span = stub<Span>({ isRecording: () => recording });
  const traced = trace.setSpan(ROOT_CONTEXT, span);
  t.mock.method(context, 'active', () => traced);
  t.mock.method(
    propagation,
    'inject',
    (_context: unknown, carrier: Record<string, string>) => {
      Object.assign(carrier, fields);
    },
  );
}

test('API-69 a start in a recorded span carries its traceparent and nothing else', async (t) => {
  active(t, true, {
    traceparent: TRACEPARENT,
    tracestate: 'vendor=SECRET',
    baggage: 'user=SECRET',
  });
  assert.deepEqual(carried(await startedHeaders()), {
    traceparent: TRACEPARENT,
  });
});

test('API-69 a start outside a recorded span carries no trace context', async (t) => {
  assert.equal(carried(await startedHeaders()), undefined);
  // Outside development the API records no span; a caller's context alone is not carried.
  active(t, false, { traceparent: TRACEPARENT });
  assert.equal(carried(await startedHeaders()), undefined);
});

test('API-69 a recorded span that the propagator writes nothing for carries nothing', async (t) => {
  active(t, true, {});
  assert.deepEqual(await startedHeaders(), {});
});
