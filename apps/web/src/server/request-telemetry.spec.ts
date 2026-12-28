// @vitest-environment node
import { AsyncLocalStorage } from 'node:async_hooks';
import { channel } from 'node:diagnostics_channel';
import { EventEmitter, once } from 'node:events';
import { IncomingMessage, ServerResponse } from 'node:http';
import { Socket } from 'node:net';
import { Writable } from 'node:stream';
import {
  context,
  INVALID_SPAN_CONTEXT,
  metrics,
  ROOT_CONTEXT,
  SpanStatusCode,
  trace,
  type Attributes,
  type Context,
  type ContextManager,
  type Span,
  type SpanStatus,
} from '@opentelemetry/api';
import { createLogger } from '@offscreen/observability';
import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { observeRequests, recordRequestError } from './request-telemetry';

/** `@opentelemetry/api` alone carries no context: the SDK's manager, reduced to what is used. */
const storage = new AsyncLocalStorage<Context>();
const manager: ContextManager = {
  active: () => storage.getStore() ?? ROOT_CONTEXT,
  with: (active, run, thisArg, ...args) =>
    storage.run(active, () => run.call(thisArg, ...args)),
  bind: (_active, target) => target,
  enable: () => manager,
  disable: () => manager,
};

interface RecordedSpan {
  readonly name: string;
  readonly parent: Span | undefined;
  readonly span: Span;
  attributes: Attributes;
  status?: SpanStatus;
  ended: number;
}
const spans: RecordedSpan[] = [];
const durations: { value: number; attributes: Attributes | undefined }[] = [];
const faults = { start: false, record: false, off: false };

function startSpan(
  name: string,
  attributes: Attributes,
  parent: Context,
): Span {
  if (faults.start) {
    throw new Error('tracer fault');
  }
  const span: Span = trace.wrapSpanContext({
    traceId: (spans.length + 1).toString(16).padStart(32, '0'),
    spanId: 'b7ad6b7169203331',
    traceFlags: 1,
    ...(faults.off && INVALID_SPAN_CONTEXT),
  });
  const recorded: RecordedSpan = {
    name,
    parent: trace.getSpan(parent),
    span,
    attributes: { ...attributes },
    ended: 0,
  };
  span.setAttributes = (more) => {
    Object.assign(recorded.attributes, more);
    return span;
  };
  span.setStatus = (status) => {
    recorded.status = status;
    return span;
  };
  span.end = () => {
    recorded.ended += 1;
  };
  spans.push(recorded);
  return span;
}

const logger = createLogger({ serviceName: 'game-web' });
const records: { fields: unknown; message: unknown; span: unknown }[] = [];

beforeAll(() => {
  context.setGlobalContextManager(manager);
  const meter = metrics.getMeter('noop');
  metrics.setGlobalMeterProvider({
    getMeter: () => ({
      ...meter,
      createHistogram: () => ({
        record: (value, attributes) => {
          if (faults.record) {
            throw new Error('instrument fault');
          }
          durations.push({ value, attributes });
        },
      }),
    }),
  });
  const tracer = trace.getTracer('noop');
  trace.setGlobalTracerProvider({
    getTracer: () => ({
      startActiveSpan: tracer.startActiveSpan.bind(tracer),
      startSpan: (name, options, parent) =>
        startSpan(name, options?.attributes ?? {}, parent ?? context.active()),
    }),
  });
  // The channel has no unsubscribe here: one observer serves the whole file.
  observeRequests(logger);
});

beforeEach(() => {
  spans.length = 0;
  durations.length = 0;
  records.length = 0;
  faults.start = false;
  faults.record = false;
  faults.off = false;
  vi.spyOn(logger, 'error').mockImplementation(
    (fields: unknown, message?: unknown) => {
      records.push({
        fields,
        message,
        span: trace.getSpan(context.active()),
      });
    },
  );
});

/** A request as Node's HTTP server publishes and emits it, answered into memory. */
function arrive(
  url: string,
  {
    method = 'GET',
    headers = {},
    listen = () => undefined,
  }: {
    method?: string;
    headers?: Record<string, string>;
    listen?: (response: ServerResponse) => void;
  } = {},
) {
  const request = new IncomingMessage(new Socket());
  Object.assign(request, { url, method, headers });
  const response = new ServerResponse(request);
  const connection = new Writable({
    write: (_chunk, _encoding, done) => {
      done();
    },
  });
  Reflect.apply(response.assignSocket.bind(response), response, [connection]);
  const server = new EventEmitter();
  server.on('request', () => {
    listen(response);
  });
  channel('http.server.request.start').publish({ request, response, server });
  server.emit('request', request, response);
  return { response, connection };
}

async function answer(response: ServerResponse, status = 200) {
  const finished = once(response, 'finish');
  response.statusCode = status;
  response.end('body');
  await finished;
}

async function serve(
  url: string,
  status = 200,
  options?: Parameters<typeof arrive>[1],
) {
  await answer(arrive(url, options).response, status);
}

describe('one duration and one trace for each request', () => {
  it('WEB-40 records method, route template, status and outcome, once, in seconds', async () => {
    await serve('/stories/4d0c3f5e?q=secret');
    expect(durations).toHaveLength(1);
    expect(durations[0]?.attributes).toEqual({
      'http.request.method': 'GET',
      'http.response.status_code': 200,
      'offscreen.http.outcome': 'completed',
      'http.route': '/stories/[storyId]',
    });
    expect(durations[0]?.value).toBeGreaterThanOrEqual(0);
    expect(durations[0]?.value).toBeLessThan(1);
    expect(records).toEqual([]);
  });

  it('WEB-41 names the server span by its template, in a new trace even with a traceparent', async () => {
    const foreign = trace.wrapSpanContext({
      traceId: '11111111111111111111111111111111',
      spanId: '2222222222222222',
      traceFlags: 1,
    });
    let inside: Span | undefined;
    const arrived = context.with(trace.setSpan(ROOT_CONTEXT, foreign), () =>
      arrive('/stories/s1', {
        headers: {
          traceparent:
            '00-11111111111111111111111111111111-2222222222222222-01',
        },
        listen: () => {
          inside = trace.getSpan(context.active());
        },
      }),
    );
    await answer(arrived.response);
    expect(spans).toHaveLength(1);
    expect(spans[0]?.name).toBe('GET /stories/[storyId]');
    expect(spans[0]?.parent).toBeUndefined();
    expect(spans[0]?.ended).toBe(1);
    expect(spans[0]?.status).toBeUndefined();
    // What Next and `fetch` do while serving it happens under this span.
    expect(inside).toBe(spans[0]?.span);
  });

  it.each(['/_next/static/chunk.js', '/api/me'])(
    'WEB-40 does not observe %s',
    async (url) => {
      await serve(url, 500);
      expect(durations).toEqual([]);
      expect(spans).toEqual([]);
      expect(records).toEqual([]);
    },
  );

  it('WEB-40 WEB-64 observes the image optimizer address as any missing page', async () => {
    await serve('/_next/image?url=%2Fa.png', 404);
    expect(durations).toHaveLength(1);
  });

  it('WEB-40 records an unknown method as _OTHER, and names its span HTTP', async () => {
    await serve('/home', 200, { method: 'BREW' });
    expect(durations[0]?.attributes?.['http.request.method']).toBe('_OTHER');
    expect(spans[0]?.name).toBe('HTTP /home');
  });

  it('WEB-40 WEB-47 gives no route when no template serves the path', async () => {
    await serve('/nowhere/4d0c3f5e', 404);
    expect(durations[0]?.attributes).not.toHaveProperty('http.route');
    expect(spans[0]?.attributes).not.toHaveProperty('http.route');
    expect(spans[0]?.name).toBe('GET');
  });
});

describe('one record for each failed request', () => {
  it('WEB-42 writes one record for a status of 500, inside its trace', async () => {
    await serve('/home', 500);
    expect(records).toEqual([
      {
        fields: { method: 'GET', route: '/home', status: 500 },
        message: 'request failed',
        span: spans[0]?.span,
      },
    ]);
    expect(spans[0]?.status).toEqual({ code: SpanStatusCode.ERROR });
  });

  it('WEB-42 WEB-43 records the class and reference of an error reported while serving, never its message', async () => {
    const error = Object.assign(new TypeError('secret story'), {
      digest: '2338947421',
    });
    await serve('/stories/s1?q=secret', 200, {
      listen: () => {
        recordRequestError(error);
      },
    });
    expect(records).toHaveLength(1);
    expect(records[0]?.fields).toEqual({
      method: 'GET',
      route: '/stories/[storyId]',
      status: 200,
      errorClass: 'TypeError',
      reference: '2338947421',
    });
    expect(spans[0]?.status).toEqual({ code: SpanStatusCode.ERROR });
  });

  it('WEB-42 gives a failure only to its own request when two are served at once', async () => {
    let during = AsyncLocalStorage.snapshot();
    const failing = arrive('/home', {
      listen: () => {
        during = AsyncLocalStorage.snapshot();
      },
    });
    const other = arrive('/stories');
    during(() => {
      recordRequestError(new TypeError('x'));
    });
    await answer(other.response);
    await answer(failing.response, 500);
    expect(records.map(({ fields }) => fields)).toEqual([
      { method: 'GET', route: '/home', status: 500, errorClass: 'TypeError' },
    ]);
  });

  it('WEB-42 records the type of a thrown non-error as its class', async () => {
    await serve('/home', 500, {
      listen: () => {
        recordRequestError('secret');
      },
    });
    expect(records[0]?.fields).toEqual({
      method: 'GET',
      route: '/home',
      status: 500,
      errorClass: 'string',
    });
  });

  it('WEB-42 WEB-43 records the class and reference when Next keeps only the trace of the request', async () => {
    const error = Object.assign(new TypeError('secret story'), {
      digest: '2338947421',
    });
    await serve('/home', 500, {
      listen: () => {
        const kept = trace.getSpan(context.active());
        if (!kept) {
          throw new Error('the request has no span');
        }
        context.with(trace.setSpan(ROOT_CONTEXT, kept), () => {
          recordRequestError(error);
        });
      },
    });
    expect(records[0]?.fields).toMatchObject({
      errorClass: 'TypeError',
      reference: '2338947421',
    });
  });

  it('WEB-76 names the class and reference of the error while export is off', async () => {
    // Without the SDK nothing carries a context, and every span is the same invalid one.
    vi.spyOn(manager, 'active').mockReturnValue(ROOT_CONTEXT);
    faults.off = true;
    await serve('/home', 500, {
      listen: () => {
        recordRequestError(
          Object.assign(new TypeError('secret story'), {
            digest: '2338947421',
          }),
        );
      },
    });
    expect(records.map(({ fields }) => fields)).toEqual([
      {
        method: 'GET',
        route: '/home',
        status: 500,
        errorClass: 'TypeError',
        reference: '2338947421',
      },
    ]);
  });

  it('WEB-76 records a page that fails after its header while export is off, as its own', async () => {
    vi.spyOn(manager, 'active').mockReturnValue(ROOT_CONTEXT);
    faults.off = true;
    let during = AsyncLocalStorage.snapshot();
    const failing = arrive('/home', {
      listen: () => {
        during = AsyncLocalStorage.snapshot();
      },
    });
    const other = arrive('/stories');
    during(() => {
      recordRequestError(new TypeError('x'));
    });
    await answer(other.response);
    await answer(failing.response);
    expect(records.map(({ fields }) => fields)).toEqual([
      { method: 'GET', route: '/home', status: 200, errorClass: 'TypeError' },
    ]);
  });

  it('WEB-42 ignores an error reported outside any request', async () => {
    recordRequestError(new TypeError('x'));
    await serve('/home');
    expect(records).toEqual([]);
  });

  it('WEB-40 WEB-42 records an aborted request once, as aborted', async () => {
    const { response, connection } = arrive('/home');
    const closed = once(response, 'close');
    connection.destroy();
    await closed;
    response.emit('finish');
    expect(durations).toHaveLength(1);
    expect(durations[0]?.attributes).toEqual({
      'http.request.method': 'GET',
      'offscreen.http.outcome': 'aborted',
      'http.route': '/home',
    });
    expect(records).toHaveLength(1);
    expect(records[0]?.message).toBe('request aborted');
    expect(spans[0]?.ended).toBe(1);
  });

  it('WEB-47 puts no URL, query value or error message in any record or attribute', async () => {
    await serve('/stories/4d0c3f5e?q=secret', 500, {
      headers: { cookie: 'session=secret' },
      listen: () => {
        recordRequestError(new Error('secret message'));
      },
    });
    const recorded = JSON.stringify({
      durations,
      spans: spans.map(({ name, attributes, status }) => ({
        name,
        attributes,
        status,
      })),
      records: records.map(({ fields, message }) => ({ fields, message })),
    });
    expect(recorded).not.toMatch(/secret|4d0c3f5e|q=/);
  });
});

describe('a telemetry fault', () => {
  it('WEB-80 leaves a request unobserved and served when its observation cannot start', async () => {
    faults.start = true;
    const listen = vi.fn();
    await serve('/home', 200, { listen });
    expect(listen).toHaveBeenCalledOnce();
    expect(durations).toEqual([]);
  });

  it('WEB-80 never disturbs the response when an instrument throws at its end', async () => {
    faults.record = true;
    const { response } = arrive('/home');
    const later = vi.fn();
    response.on('finish', later);
    await answer(response);
    expect(later).toHaveBeenCalledOnce();
  });
});
