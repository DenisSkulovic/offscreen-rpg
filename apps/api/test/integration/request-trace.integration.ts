// The request span and its place in the logs, over the real application with the real
// telemetry startup. Telemetry is process-global: each test file has a process of its own.
import assert from 'node:assert/strict';
// First: everything below is imported after telemetry started, as `start-api.ts` does.
import { ended } from '../fixtures/observation-telemetry.js';
import { defaultPayloadConverter } from '@temporalio/client';
import express from 'express';
import { beforeAll, describe, test } from 'vitest';
import type { ReadableSpan } from '@offscreen/observability/startup';
import { ExecutionTraceClient } from '../../src/host/story-runtime/execution-trace.client.js';
import { createLocalInspection } from '../../src/host/local-inspection.module.js';
import type { DevInspection } from '../../src/modules/story-play/story-play.providers.js';
import { RequestMetricsMiddleware } from '../../src/observation/request-metrics.middleware.js';
import { isRequestSpan } from '../../src/observation/span-admission.rules.js';
import {
  database,
  ORIGIN,
  SIGNED_IN,
  withApp,
  type Served,
  type Lookup,
} from '../fixtures/api-app.js';
import { inMemory, settle, type Client } from '../fixtures/in-memory.js';
import { capturedLog } from '../fixtures/observation-log.js';
import { recordRequests } from '../fixtures/request-metrics.js';
import { stub } from '../fixtures/stub.js';

type Inspection = DevInspection['inspection'];
type Start = Parameters<ExecutionTraceClient['startWithDetails']>;
type Headers = Record<string, string>;

const requestMetrics = () => {
  const middleware = new RequestMetricsMiddleware();
  return middleware.use.bind(middleware);
};

const CALLER_TRACE = '4bf92f3577b34da6a3ce929d0e0e4736';
const HOSTILE = {
  traceparent: `00-${CALLER_TRACE}-00f067aa0ba902b7-01`,
  tracestate: 'vendor=SECRET-TRACESTATE',
  baggage: 'user=SECRET-BAGGAGE',
  'user-agent': 'SECRET-AGENT',
  'x-forwarded-for': 'SECRET-FORWARDED',
};
const FIRST = '11111111-1111-4111-8111-111111111111';
const SECOND = '22222222-2222-4222-8222-222222222222';

const requestSpans = () => ended.filter(isRequestSpan);

async function until(condition: () => boolean) {
  for (let i = 0; i < 200 && !condition(); i++) {
    await settle();
  }
}

/** A failed session lookup for the cookie that says so. */
const lookup: Lookup = (headers) =>
  headers.get('cookie')?.includes('boom')
    ? Promise.reject(new Error('SECRET-EXCEPTION'))
    : Promise.resolve(SIGNED_IN);

/** What two event streams do: the first story's never opens, the second's ends with its client. */
function abandonedStreams() {
  let reach: () => void = () => undefined;
  const reached = new Promise<void>((resolve) => (reach = resolve));
  const events: Inspection['events'] = (_developer, storyId, signal) => {
    if (storyId !== SECOND) {
      reach();
      return new Promise(() => undefined);
    }
    return Promise.resolve({
      [Symbol.asyncIterator]: () => ({
        next: async () => {
          await new Promise((resolve) => {
            signal.addEventListener('abort', resolve, { once: true });
          });
          return { done: true, value: undefined };
        },
        return: () => Promise.resolve({ done: true, value: undefined }),
      }),
    });
  };
  return { reached, events };
}

const cookie = 'x.session_token=SECRET-COOKIE';

/** Sends one request of each outcome, in order, and answers their statuses. */
async function sendEach({ fetch, url, owner }: Served): Promise<number[]> {
  const call = async (
    method: string,
    path: string,
    { headers, body }: { headers?: Headers; body?: string } = {},
  ) => {
    const response = await fetch(`${url}${path}`, {
      method,
      headers: { origin: ORIGIN, ...HOSTILE, ...headers },
      body: body ?? null,
    });
    await response.arrayBuffer();
    return response.status;
  };
  const json = { 'content-type': 'application/json' };
  return [
    await call('GET', '/api/me', { headers: { cookie } }),
    await call('GET', '/api/me', {
      headers: { cookie: 'x.session_token=boom' },
    }),
    await call('GET', '/api/SECRET-UNMATCHED?token=SECRET-QUERY'),
    await call('POST', '/api/stories', {
      headers: { origin: 'http://evil.example' },
    }),
    await call('POST', `/api/stories/${FIRST}/attempts/${SECOND}/retry`, {
      headers: json,
      body: '{SECRET-BODY',
    }),
    // With the tag of the session the lookup finds, so that it reaches the deletion (AN-28).
    await call('POST', '/api/auth/sign-out', {
      headers: { ...json, 'x-offscreen-owner': owner },
      body: '{"SECRET-BODY":1}',
    }),
    await call('GET', `/api/stories/${FIRST}/passages/7`),
    // Fails in the guard, after the route's parser has read the body from the socket.
    await call('POST', '/api/stories', {
      headers: { ...json, cookie: 'x.session_token=boom' },
      body: '{"SECRET-BODY":1}',
    }),
  ];
}

/** Opens a story's event stream and leaves it once `open` says it is open. */
const leaving =
  ({ fetch, url }: Client, owner: string) =>
  async (
    storyId: string,
    open: (request: Promise<Response>) => Promise<void>,
  ) => {
    const leaver = new AbortController();
    const request = fetch(
      `${url}/api/dev/stories/${storyId}/events?owner=${owner}`,
      { headers: { ...HOSTILE, cookie }, signal: leaver.signal },
    );
    const response = request.then((answer) => answer.text());
    await open(request);
    leaver.abort();
    await assert.rejects(response, { name: 'AbortError' });
  };

describe('one request of each outcome', () => {
  const { lines, logger } = capturedLog();
  let spans: ReadableSpan[] = [];
  let observations = 0;

  const terminal = () =>
    lines.filter(({ msg }) =>
      /^request (completed|failed|aborted)$/.test(String(msg)),
    );
  const recorded = (count: number) =>
    until(() => terminal().length === count && requestSpans().length === count);
  const ids = (span: ReadableSpan) =>
    `${span.spanContext().traceId} ${span.spanContext().spanId}`;
  const logged = ({ trace_id, span_id }: Record<string, unknown>) =>
    `${String(trace_id)} ${String(span_id)}`;

  beforeAll(async () => {
    const collect = recordRequests();
    const { reached, events } = abandonedStreams();
    await withApp(
      {
        lookup,
        over: database({ checkConnection: () => Promise.resolve() }),
        logger,
        localInspection: createLocalInspection(),
        story: {
          dev: { inspectors: [], inspection: stub<Inspection>({ events }) },
        },
      },
      async (client) => {
        await sendEach(client);
        const leave = leaving(client, client.owner);
        await leave(FIRST, () => reached);
        // The client sees its abort before the server records it; the spans are compared in order.
        await recorded(9);
        await leave(SECOND, async (request) => {
          await request;
        });
        await recorded(10);
      },
    );
    spans = requestSpans();
    observations = (await collect()).reduce((sum, { count }) => sum + count, 0);
  });

  test('API-51 each request is one server span with its route, status and outcome', () => {
    assert.deepEqual(
      spans.map((span) => [
        span.name,
        span.attributes['http.response.status_code'],
        span.attributes['offscreen.http.outcome'],
        span.status.code,
      ]),
      [
        ['GET /api/me', 200, 'completed', 0],
        ['GET /api/me', 500, 'completed', 2],
        ['GET', 404, 'completed', 0],
        ['POST', 403, 'completed', 0],
        ['POST', 400, 'completed', 0],
        // The stub database cannot confirm the end of the session (AN-28).
        ['POST /api/auth/sign-out', 503, 'completed', 2],
        ['GET /api/stories/:storyId/passages/:number', 428, 'completed', 0],
        ['POST /api/stories', 500, 'completed', 2],
        ['GET /api/dev/stories/:storyId/events', undefined, 'aborted', 0],
        ['GET /api/dev/stories/:storyId/events', 200, 'aborted', 0],
      ],
    );
    assert.equal(new Set(spans.map(ids)).size, spans.length);
  });

  test('API-49 each request is one duration observation, an abandoned one included', () => {
    assert.equal(observations, 10);
  });

  test("API-52 every log record carries the ids of its own request's span", () => {
    assert.equal(terminal().length, 10);
    assert.deepEqual(terminal().map(logged), spans.map(ids));
    assert.deepEqual(
      lines.filter((line) => line.msg === 'request exception').map(logged),
      [1, 5, 7].map((index) => spans.map(ids)[index]),
    );
  });

  test('API-51 a span holds nothing that a caller sent but the trace it belongs to', () => {
    assert.equal(spans.length, 10);
    const held = JSON.stringify(
      spans.map(({ name, attributes, events, links, status }) => [
        name,
        attributes,
        events,
        links,
        status,
      ]),
    );
    assert.ok(!held.includes('SECRET'), held);
    assert.ok(!held.includes(FIRST) && !held.includes(SECOND), held);
  });

  test('API-48 no log record holds what a caller sent or what an error said', () => {
    assert.notEqual(lines.length, 0);
    assert.ok(!JSON.stringify(lines).includes('SECRET'));
  });
});

/** What the interceptor hands on: the start's headers, as decoded by the Worker. */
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

test("API-69 a durable execution started in a request carries that request's trace", async () => {
  const server = express();
  server.use(requestMetrics());
  let headers: Start[0]['headers'] = {};
  server.post('/api/stories/launches', (_request, response, next) => {
    startedHeaders().then((started) => {
      headers = started;
      response.end();
    }, next);
  });
  const { fetch, url } = await inMemory(server);
  const before = ended.length;
  const response = await fetch(`${url}/api/stories/launches`, {
    method: 'POST',
    headers: { traceparent: HOSTILE.traceparent },
  });
  await response.arrayBuffer();
  await until(() => ended.length > before);
  const span = ended.slice(before).find(isRequestSpan);
  assert.ok(span);
  const { traceId, spanId } = span.spanContext();
  // Only the W3C traceparent, naming the request's own span; nothing of tracestate or baggage.
  assert.deepEqual(carried(headers), {
    traceparent: `00-${traceId}-${spanId}-01`,
  });
  assert.equal(traceId, CALLER_TRACE);
});
