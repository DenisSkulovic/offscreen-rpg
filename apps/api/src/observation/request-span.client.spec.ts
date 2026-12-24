import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import {
  context,
  propagation,
  SpanStatusCode,
  trace,
  type Span,
  type Tracer,
} from '@opentelemetry/api';
import { exchange } from '../../test/fixtures/observation-exchange.js';
import { ended, lastEnded } from '../../test/fixtures/observation-telemetry.js';
import { stub } from '../../test/fixtures/stub.js';
import {
  RequestSpanClient,
  type RequestDescription,
} from './request-span.client.js';

// Imported after telemetry started, as `start-api.ts` does, so that Pino is instrumented.
const { capturedLog } = await import('../../test/fixtures/observation-log.js');

const CALLER_TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';
const TRACEPARENT = `00-${CALLER_TRACE}-00f067aa0ba902b7-01`;

const client = () => new RequestSpanClient(trace.getTracer('offscreen.http'));

const completed: RequestDescription = {
  method: 'GET',
  route: '/api/me',
  status: 200,
  outcome: 'completed',
};

function started(headers: Record<string, string | string[]> = {}) {
  const traced = client().start('GET', headers);
  assert.ok(traced);
  return traced;
}

test('API-51 a request span joins the W3C trace context the request carries', () => {
  const traced = started({ traceparent: TRACEPARENT });
  client().end(traced, completed);
  const span = lastEnded();
  assert.equal(span.spanContext().traceId, CALLER_TRACE);
  assert.equal(span.parentSpanContext?.spanId, '00f067aa0ba902b7');
});

test('API-51 tracestate and baggage are never read', () => {
  const traced = started({
    traceparent: TRACEPARENT,
    tracestate: 'vendor=SECRET-TRACESTATE',
    baggage: 'user=SECRET-BAGGAGE',
  });
  assert.equal(traced.span.spanContext().traceState, undefined);
  assert.equal(propagation.getBaggage(traced.requestContext), undefined);
  client().end(traced, completed);
});

test('API-51 without one readable traceparent the request starts a trace of its own', () => {
  const headerSets: Record<string, string | string[]>[] = [
    {},
    { traceparent: [TRACEPARENT] },
  ];
  for (const headers of headerSets) {
    const traced = started(headers);
    assert.notEqual(traced.span.spanContext().traceId, CALLER_TRACE);
    client().end(traced, completed);
    assert.equal(lastEnded().parentSpanContext, undefined);
  }
});

test('API-51 the ended span carries the description, and only a completed 5xx is an error', () => {
  for (const [route, status, outcome, code] of [
    ['/api/me', 200, 'completed', SpanStatusCode.UNSET],
    [undefined, 500, 'completed', SpanStatusCode.ERROR],
    [undefined, 500, 'aborted', SpanStatusCode.UNSET],
    ['/api/me', undefined, 'aborted', SpanStatusCode.UNSET],
  ] as const) {
    const traced = started();
    client().end(traced, { method: 'GET', route, status, outcome });
    const span = lastEnded();
    assert.equal(span.name, route ? `GET ${route}` : 'GET');
    assert.deepEqual(span.status, { code });
    assert.deepEqual(span.attributes, {
      'http.request.method': 'GET',
      ...(status && { 'http.response.status_code': status }),
      ...(route && { 'http.route': route }),
      'offscreen.http.outcome': outcome,
    });
  }
});

test('API-52 a response ended or abandoned amid another request keeps its own IDs', async () => {
  const { lines, logger } = capturedLog();
  const active = () => trace.getActiveSpan()?.spanContext().spanId;
  const own: Record<string, string | undefined> = {};
  const first = exchange();
  const second = exchange();
  const serve = (
    name: string,
    { response }: ReturnType<typeof exchange>,
    handle: () => void,
  ) => {
    const traced = started();
    client().bind(traced, response);
    client().continueWithin(traced, () => {
      own[name] = active();
      for (const event of ['finish', 'close']) {
        response.once(event, () => {
          logger.info({ name, event }, 'seen');
        });
      }
      handle();
    });
  };
  serve('first', first, () => {
    void 0;
  });
  let firstDone: Promise<void> = Promise.resolve();
  // The second request ends the first one's response from inside its own context.
  serve('second', second, () => {
    firstDone = first.complete();
  });
  await firstDone;
  await first.disconnect();
  await second.disconnect();

  assert.notEqual(own.first, own.second);
  assert.deepEqual(
    lines.map((line) => [line.name, line.event, line.span_id]),
    [
      ['first', 'finish', own.first],
      ['first', 'close', own.first],
      ['second', 'close', own.second],
    ],
  );
});

const boom = () => {
  throw new Error('telemetry broke');
};

test('API-63 a tracer that cannot start a span leaves the request without one', () => {
  const broken = new RequestSpanClient(stub<Tracer>({ startSpan: boom }));
  assert.equal(broken.start('GET', {}), undefined);
});

test('API-63 a response that cannot be bound to its context is still served', () => {
  const traced = started();
  vi.spyOn(context, 'bind').mockImplementation(boom);
  assert.doesNotThrow(() => {
    client().bind(traced, exchange().response);
  });
});

test('API-63 the request continues once when its context cannot be entered', () => {
  const traced = started();
  vi.spyOn(context, 'with').mockImplementation(boom);
  let calls = 0;
  client().continueWithin(traced, () => {
    calls += 1;
  });
  assert.equal(calls, 1);
});

test('API-63 a failure of the application is thrown on, and the request is not continued twice', () => {
  const failure = new Error('application failure');
  let calls = 0;
  assert.throws(
    () => {
      client().continueWithin(started(), () => {
        calls += 1;
        throw failure;
      });
    },
    (error) => error === failure,
  );
  assert.equal(calls, 1);
});

test('API-63 a span that cannot be described does not fail the response', () => {
  const before = ended.length;
  const span = stub<Span>({ updateName: boom });
  assert.doesNotThrow(() => {
    client().end({ span, requestContext: context.active() }, completed);
  });
  assert.equal(ended.length, before);
});
