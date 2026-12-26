import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  ROOT_CONTEXT,
  SpanKind,
  SpanStatusCode,
  trace,
  type Context,
  type Link,
  type Span,
} from '@opentelemetry/api';
import { lastEnded } from '../../test/fixtures/observation-telemetry.js';
import {
  isApiSpan,
  isOperationSpan,
  isRequestSpan,
} from './span-admission.rules.js';

const STORY = '11111111-1111-4111-8111-111111111111';

type Options = Readonly<{
  scope?: string;
  name?: string;
  kind?: SpanKind;
  from?: Context;
  links?: Link[];
}>;

/** A real span that ends as the SDK hands it to the export queue. */
function made(
  attributes: Record<string, string | number>,
  defaults: Required<Pick<Options, 'scope' | 'name' | 'kind' | 'from'>>,
  change: (span: Span) => void = () => undefined,
  options: Options = {},
) {
  const { scope, name, kind, from, links = [] } = { ...defaults, ...options };
  const span = trace
    .getTracer(scope)
    .startSpan(name, { kind, links, attributes }, from);
  change(span);
  span.end();
  return lastEnded();
}

const good = {
  'http.request.method': 'GET',
  'http.route': '/api/me',
  'http.response.status_code': 200,
  'offscreen.http.outcome': 'completed',
};

const requestSpan = (change?: (span: Span) => void, options?: Options) =>
  made(
    good,
    {
      scope: 'offscreen.http',
      name: 'GET /api/me',
      kind: SpanKind.SERVER,
      from: ROOT_CONTEXT,
    },
    change,
    options,
  );

test('API-62 only the exact request span is admitted', () => {
  assert.equal(isRequestSpan(requestSpan()), true);

  const other = trace.getTracer('other').startSpan('other', {}, ROOT_CONTEXT);
  const admitted = (change?: (span: Span) => void, options?: Options) =>
    isRequestSpan(requestSpan(change, options));
  const refused = {
    scope: admitted(undefined, { scope: 'better-auth' }),
    name: admitted(undefined, { name: `GET /api/stories/${STORY}` }),
    kind: admitted(undefined, { kind: SpanKind.CLIENT }),
    parent: admitted(undefined, {
      from: trace.setSpan(ROOT_CONTEXT, other),
    }),
    link: admitted(undefined, { links: [{ context: other.spanContext() }] }),
    event: admitted((span) => span.addEvent('SECRET')),
    exception: admitted((span) => {
      span.recordException(new Error('SECRET'));
    }),
    description: admitted((span) =>
      span.setStatus({ code: SpanStatusCode.ERROR, message: 'SECRET' }),
    ),
    errorOn200: admitted((span) =>
      span.setStatus({ code: SpanStatusCode.ERROR }),
    ),
    extra: admitted((span) => span.setAttribute('url.path', '/SECRET')),
    route: admitted((span) => span.setAttribute('http.route', '/api/SECRET')),
    status: admitted((span) =>
      span.setAttribute('http.response.status_code', '200'),
    ),
    outcome: admitted((span) =>
      span.setAttribute('offscreen.http.outcome', 'SECRET'),
    ),
    method: admitted((span) =>
      span.setAttribute('http.request.method', 'SECRET'),
    ),
  };
  other.end();
  for (const [what, result] of Object.entries(refused)) {
    assert.equal(result, false, what);
  }
});

test('API-62 a joined parent, an abandoned request and a completed 5xx error are admitted, a completed span without status is not', () => {
  const remote = trace.setSpanContext(ROOT_CONTEXT, {
    traceId: '4bf92f3577b34da6a3ce929d0e0e4736',
    spanId: '00f067aa0ba902b7',
    traceFlags: 1,
    isRemote: true,
  });
  assert.equal(isRequestSpan(requestSpan(undefined, { from: remote })), true);
  const bare = (
    attributes: Record<string, string | number>,
    code?: SpanStatusCode,
  ) =>
    isRequestSpan(
      made(
        attributes,
        {
          scope: 'offscreen.http',
          name: 'GET',
          kind: SpanKind.SERVER,
          from: ROOT_CONTEXT,
        },
        (span) => {
          if (code !== undefined) {
            span.setStatus({ code });
          }
        },
      ),
    );
  const method = { 'http.request.method': 'GET' };
  const aborted = { ...method, 'offscreen.http.outcome': 'aborted' };
  const done = { ...method, 'offscreen.http.outcome': 'completed' };
  assert.equal(bare(aborted), true);
  assert.equal(bare(done), false);
  const failed = { ...done, 'http.response.status_code': 500 };
  assert.equal(bare(failed, SpanStatusCode.ERROR), true);
  assert.equal(bare(failed), false);
});

/** Runs `run` under a live request span, the only parent an operation span has. */
function underRequest(run: (under: Context, parent: Span) => void) {
  const parent = trace
    .getTracer('offscreen.http')
    .startSpan('GET', { kind: SpanKind.SERVER }, ROOT_CONTEXT);
  run(trace.setSpan(ROOT_CONTEXT, parent), parent);
  parent.end();
}

const operationSpan = (
  under: Context,
  change?: (span: Span) => void,
  options?: Options,
) =>
  made(
    { 'offscreen.operation.outcome': 'returned' },
    {
      scope: 'offscreen.api.operations',
      name: 'story.start',
      kind: SpanKind.INTERNAL,
      from: under,
    },
    change,
    options,
  );

test('API-62 API-91 only the exact operation span is admitted', () => {
  underRequest((under, parent) => {
    const admitted = (change?: (span: Span) => void, options?: Options) =>
      isOperationSpan(operationSpan(under, change, options));
    assert.equal(admitted(), true);
    const remote = trace.setSpanContext(ROOT_CONTEXT, {
      ...parent.spanContext(),
      isRemote: true,
    });
    const refused = {
      scope: admitted(undefined, { scope: 'ai' }),
      name: admitted(undefined, { name: 'story.delete' }),
      kind: admitted(undefined, { kind: SpanKind.CLIENT }),
      root: admitted(undefined, { from: ROOT_CONTEXT }),
      remoteParent: admitted(undefined, { from: remote }),
      link: admitted(undefined, {
        links: [{ context: parent.spanContext() }],
      }),
      event: admitted((span) => span.addEvent('SECRET')),
      extra: admitted((span) => span.setAttribute('user.id', 'SECRET')),
      outcome: admitted((span) =>
        span.setAttribute('offscreen.operation.outcome', 'succeeded'),
      ),
      errorOnReturned: admitted((span) =>
        span.setStatus({ code: SpanStatusCode.ERROR }),
      ),
      threwWithoutError: admitted((span) =>
        span.setAttribute('offscreen.operation.outcome', 'threw'),
      ),
      description: admitted((span) => {
        span.setAttribute('offscreen.operation.outcome', 'threw');
        span.setStatus({ code: SpanStatusCode.ERROR, message: 'SECRET' });
      }),
    };
    for (const [what, result] of Object.entries(refused)) {
      assert.equal(result, false, what);
    }
  });
});

test('API-62 the request span and the operation span leave the process, nothing else', () => {
  assert.equal(isApiSpan(requestSpan()), true);
  underRequest((under) => {
    assert.equal(isApiSpan(operationSpan(under)), true);
    assert.equal(
      isApiSpan(operationSpan(under, undefined, { scope: 'ai' })),
      false,
    );
  });
});
