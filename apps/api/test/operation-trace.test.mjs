// Operation child spans over the built application with the real telemetry startup. The
// Collector address answers nothing, so spans are read where the application hands them to
// the export queue.
// Own process (node --test runs each file separately): telemetry is process-global.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { after, test } from 'node:test';
import { startTelemetry } from '@offscreen/observability/startup';
import {
  isApiSpan,
  isOperationSpan,
  isRequestSpan,
} from '../dist/src/bootstrap/request-span-admission.js';
import {
  OPERATION_NAMES,
  traceOperation,
} from '../dist/src/bootstrap/operation-tracing.js';

const ended = [];
const telemetry = startTelemetry({
  serviceName: 'game-api',
  enabled: true,
  endpoint: 'http://127.0.0.1:9',
  deployment: 'development',
  traces: true,
  sampleRatio: 1,
  admitSpan: (span) => {
    ended.push(span);
    return isApiSpan(span);
  },
});
after(() => telemetry.shutdown());

// Imported after telemetry started, as `start-api.ts` does.
const { context, ROOT_CONTEXT, SpanKind, SpanStatusCode, trace } =
  await import('@opentelemetry/api');
const { createAuth, deriveOwnerTag } = await import('@offscreen/authn');
const { createLogger } = await import('@offscreen/observability');
const { createApp } = await import('../dist/src/app.js');

const ORIGIN = 'http://localhost:3000';
const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const USER = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };
const admitted = {
  status: 'admitted',
  storyId: ID,
  admissionId: ID,
  attemptId: OTHER,
};
const decision = {
  quoteToken: 't',
  expectedPublicationId: ID,
  optionOrdinal: 0,
};
const quoteBody = {
  purpose: 'retry',
  commandKey: OTHER,
  tuple: { expectedAttemptId: ID },
};
const OPERATIONS = {
  quoteLaunch: async () => ({ status: 'quoted' }),
  quoteCommand: async () => ({ status: 'quoted' }),
  launchStory: async () => ({
    status: 'replayed',
    launchId: ID,
    storyId: OTHER,
    attemptId: null,
  }),
  admitDecision: async () => admitted,
  admitOpeningStart: async () => admitted,
  admitRetry: async () => admitted,
  readLaunchStatus: async () => ({ status: 'found', launch: {} }),
  readOperationStatus: async () => ({ status: 'found', operation: {} }),
  readStoryView: async () => ({}),
  listPublications: async () => ({ kind: 'ok' }),
  readPublication: async () => ({ kind: 'ok', publication: {} }),
  readHome: async () => ({}),
  listStories: async () => ({ kind: 'ok' }),
};

async function until(condition) {
  for (let i = 0; i < 200 && !condition(); i++) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.ok(condition(), 'timed out');
}

/** The real app with a signed-in session and provider-free story operations. */
async function withApp(operations, run) {
  const lines = [];
  const starts = [];
  // `startAdmitted` reads the pending attempt row before it asks Temporal.
  const database = {
    close: async () => {
      void 0;
    },
    db: { execute: async () => ({ rows: [{}] }) },
  };
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'operation-trace-placeholder-secret-12345',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  auth.api.getSession = async () => ({ user: USER, session: { id: 's-1' } });
  const app = await createApp(database, auth, ORIGIN, {
    logger: createLogger(
      { serviceName: 'game-api' },
      { write: (line) => lines.push(JSON.parse(line)) },
    ),
    story: {
      keys: { current: { kid: 'k', key: Buffer.alloc(32) }, previous: [] },
      quoteTtlSeconds: 600,
      release: { listTemplates: () => [], listExperiences: () => [] },
      subscriber: {
        subscribe: async () => async () => {
          void 0;
        },
      },
      writer: { policy: {} },
      execution: {
        taskQueue: 'q',
        client: {
          withDeadline: (_deadline, start) => start(),
          workflow: {
            start: async () => {
              starts.push('start');
              throw new Error('SECRET temporal down');
            },
          },
        },
      },
      operations: { ...OPERATIONS, ...operations },
    },
  });
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  const owner = deriveOwnerTag(auth.ownerTagKey, USER.id, 's-1');
  const call = (method, path, body, signal) =>
    fetch(`${url}/api/${path}`, {
      method,
      headers: {
        cookie: 'x.session_token=1',
        origin: ORIGIN,
        'x-offscreen-owner': owner,
        'x-offscreen-quote': 'token',
        ...(body && { 'content-type': 'application/json' }),
      },
      ...(body && { body: JSON.stringify(body) }),
      signal,
    }).then(async (response) => {
      await response.arrayBuffer();
      return response.status;
    });
  try {
    await run({ call, lines, starts });
  } finally {
    await app.close();
  }
}

const id = (span) => span.spanContext().spanId;

/** The spans of one request: its own, and its children in the order they ended. */
async function traceOf(act) {
  const from = ended.length;
  const status = await act();
  const mine = () => ended.slice(from);
  await until(() => mine().some(isRequestSpan));
  const request = mine().find(isRequestSpan);
  const children = mine().filter((span) => span !== request);
  for (const child of children) {
    assert.equal(isOperationSpan(child), true, child.name);
    assert.equal(
      child.spanContext().traceId,
      request.spanContext().traceId,
      child.name,
    );
    assert.equal(child.parentSpanContext.spanId, id(request), child.name);
  }
  return {
    status,
    request,
    children,
    names: children.map((span) => span.name),
    outcomes: children.map((span) => [
      span.name,
      span.attributes['offscreen.operation.outcome'],
      span.status.code,
    ]),
  };
}

const launchBody = {
  selection: {
    kind: 'prepared',
    experiencePin: { key: 'k', version: 1, digest: 'a'.repeat(64) },
    supportedCustomization: {
      profilePin: { profileId: ID, revisionId: ID },
      references: [],
      creativeSettings: {
        overrides: {},
        invention: Object.fromEntries(
          ['characters', 'places', 'groups', 'worldElements', 'history'].map(
            (domain) => [domain, 'broad'],
          ),
        ),
        inventionPreset: 'open-world',
      },
    },
    inspect: false,
  },
  quoteToken: 't',
};

test('API-51 every instrumented route has its session check and its operation as children', async () => {
  const start = 'story.request_attempt_start';
  const routes = [
    ['GET', 'me', undefined, []],
    ['GET', 'stories/home', undefined, ['story.read_home']],
    ['GET', 'stories', undefined, ['story.list']],
    ['GET', `stories/launches/${ID}`, undefined, ['story.read_launch_status']],
    ['GET', `stories/${ID}`, undefined, ['story.read_view']],
    [
      'GET',
      `stories/${ID}/operations/${OTHER}`,
      undefined,
      ['story.read_operation_status'],
    ],
    [
      'GET',
      `stories/${ID}/publications`,
      undefined,
      ['story.list_publications'],
    ],
    [
      'GET',
      `stories/${ID}/publications/7`,
      undefined,
      ['story.read_publication'],
    ],
    ['POST', 'stories/launch-quotes', {}, ['story.quote_launch']],
    ['POST', `stories/${ID}/quotes`, quoteBody, ['story.quote_command']],
    ['PUT', `stories/launches/${ID}`, launchBody, ['story.launch', start]],
    [
      'PUT',
      `stories/${ID}/decisions/${OTHER}`,
      decision,
      ['story.admit_decision', start],
    ],
    [
      'PUT',
      `stories/${ID}/opening-start/${OTHER}`,
      { quoteToken: 't', expectedFoundationId: ID },
      ['story.admit_opening_start', start],
    ],
    [
      'PUT',
      `stories/${ID}/retries/${OTHER}`,
      { quoteToken: 't', expectedAttemptId: ID },
      ['story.admit_retry', start],
    ],
  ];
  const seen = new Set();
  await withApp({}, async ({ call, lines, starts }) => {
    for (const [method, path, body, operations] of routes) {
      const result = await traceOf(() => call(method, path, body));
      assert.ok(result.status < 300, `${method} ${path} ${result.status}`);
      assert.deepEqual(result.names, ['auth.verify_session', ...operations]);
      for (const [name, outcome, code] of result.outcomes) {
        // The Temporal start fails here; the request to start still returns.
        assert.deepEqual([outcome, code], ['returned', 0], name);
        seen.add(name);
      }
    }
    // The launch replay has no attempt to start; the three admissions do.
    assert.equal(starts.length, 3);
    // A record written inside an operation names that child span.
    const warned = lines.find(
      (line) =>
        line.msg === 'story play attempt start failed; left to the reconciler',
    );
    const child = ended.find(
      (span) =>
        span.name === start && span.spanContext().spanId === warned.span_id,
    );
    assert.equal(child.spanContext().traceId, warned.trace_id);
    assert.ok(!JSON.stringify(lines).includes('SECRET'));
  });
  assert.deepEqual([...seen].sort(), [...OPERATION_NAMES].sort());
});

test('API-51 a returned refusal is returned; a thrown failure is an error without detail', async () => {
  let result = async () => ({ status: 'refused', code: 'stale_head' });
  await withApp(
    { admitDecision: () => result() },
    async ({ call, lines, starts }) => {
      const put = () =>
        call('PUT', `stories/${ID}/decisions/${OTHER}`, decision);
      const refused = await traceOf(put);
      assert.equal(refused.status, 409);
      assert.deepEqual(refused.outcomes, [
        ['auth.verify_session', 'returned', SpanStatusCode.UNSET],
        ['story.admit_decision', 'returned', SpanStatusCode.UNSET],
      ]);

      result = async () => {
        throw new Error('SECRET-EXCEPTION');
      };
      const failed = await traceOf(put);
      assert.equal(failed.status, 500);
      assert.deepEqual(failed.outcomes[1], [
        'story.admit_decision',
        'threw',
        SpanStatusCode.ERROR,
      ]);
      const [, child] = failed.children;
      assert.deepEqual(
        [child.status, child.events, child.attributes],
        [
          { code: SpanStatusCode.ERROR },
          [],
          { 'offscreen.operation.outcome': 'threw' },
        ],
      );
      // Neither stops short of the other: no start after a failed admission.
      assert.equal(starts.length, 0);
      assert.ok(lines.some((line) => line.msg === 'request exception'));
    },
  );
});

test('API-51 overlapping requests keep their own children', async () => {
  const gates = {};
  const gated = (name, value) => () =>
    new Promise((resolve) => (gates[name] = () => resolve(value)));
  await withApp(
    {
      readHome: gated('home', {}),
      readStoryView: gated('view', {}),
    },
    async ({ call }) => {
      const from = ended.length;
      const home = call('GET', 'stories/home');
      await until(() => gates.home);
      const view = call('GET', `stories/${ID}`);
      await until(() => gates.view);
      gates.home();
      await home;
      gates.view();
      await view;
      await until(() => ended.slice(from).filter(isRequestSpan).length === 2);
      const spans = ended.slice(from);
      for (const [route, operation] of [
        ['GET /api/stories/home', 'story.read_home'],
        ['GET /api/stories/:storyId', 'story.read_view'],
      ]) {
        const request = spans.find((span) => span.name === route);
        assert.deepEqual(
          spans
            .filter((span) => span.parentSpanContext?.spanId === id(request))
            .map((span) => span.name),
          ['auth.verify_session', operation],
        );
      }
    },
  );
});

test('API-51 a client leaving does not end the operation span early', async () => {
  let finish;
  await withApp(
    {
      admitDecision: () =>
        new Promise((resolve) => (finish = () => resolve(admitted))),
    },
    async ({ call, starts }) => {
      const from = ended.length;
      const leaving = new AbortController();
      const put = call(
        'PUT',
        `stories/${ID}/decisions/${OTHER}`,
        decision,
        leaving.signal,
      );
      await until(() => finish);
      leaving.abort();
      await assert.rejects(put, { name: 'AbortError' });
      await until(() => ended.slice(from).some(isRequestSpan));
      const admit = () =>
        ended.slice(from).find((span) => span.name === 'story.admit_decision');
      assert.equal(admit(), undefined);
      // Nothing is asked to start while the admission is still running.
      assert.equal(starts.length, 0);
      finish();
      await until(() => starts.length === 1);
      assert.equal(
        admit().attributes['offscreen.operation.outcome'],
        'returned',
      );
      // The request's span had ended before the start was asked for, so it gets no child.
      assert.ok(
        !ended
          .slice(from)
          .some((span) => span.name === 'story.request_attempt_start'),
      );
    },
  );
});

test('API-63 without a recording request span the operation just runs', async () => {
  const from = ended.length;
  let calls = 0;
  const run = () =>
    traceOperation('story.list', async () => {
      calls += 1;
      return 'value';
    });
  assert.equal(await run(), 'value');
  const over = trace.getTracer('offscreen.http').startSpan('GET');
  over.end();
  assert.equal(
    await context.with(trace.setSpan(ROOT_CONTEXT, over), run),
    'value',
  );
  assert.equal(calls, 2);
  assert.deepEqual(
    ended.slice(from).map((span) => span.name),
    ['GET'],
  );
});

test('API-51 only the exact operation span is admitted', () => {
  const parent = trace
    .getTracer('offscreen.http')
    .startSpan('GET', { kind: SpanKind.SERVER }, ROOT_CONTEXT);
  const under = trace.setSpan(ROOT_CONTEXT, parent);
  const admitted = (
    change = () => {
      void 0;
    },
    options = {},
  ) => {
    const {
      scope = 'offscreen.api.operations',
      name = 'story.list',
      kind = SpanKind.INTERNAL,
      from = under,
      links,
    } = options;
    const span = trace.getTracer(scope).startSpan(
      name,
      {
        kind,
        links,
        attributes: { 'offscreen.operation.outcome': 'returned' },
      },
      from,
    );
    change(span);
    span.end();
    return isOperationSpan(ended.at(-1));
  };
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
    link: admitted(undefined, { links: [{ context: parent.spanContext() }] }),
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
  parent.end();
  for (const [what, result] of Object.entries(refused)) {
    assert.equal(result, false, what);
  }
});

// Last: it replaces the global tracer provider.
test('API-63 a tracing fault neither repeats the operation nor changes what it does', async () => {
  const boom = () => {
    throw new Error('telemetry broke');
  };
  const faults = {
    startThrows: boom,
    startThrowsAfterTheCallback: (_name, _options, run) => {
      run({
        setAttribute() {
          void 0;
        },
        setStatus() {
          void 0;
        },
        end() {
          void 0;
        },
      });
      boom();
    },
    startNeverCallsBack: () => {
      void 0;
    },
    endingThrows: (_name, _options, run) =>
      run({ setAttribute: boom, setStatus: boom, end: boom }),
  };
  // A span that claims to be recording, so the helper tries to trace.
  const recording = trace.setSpan(ROOT_CONTEXT, { isRecording: () => true });
  const failure = new Error('application failure');
  for (const [fault, startActiveSpan] of Object.entries(faults)) {
    trace.disable();
    trace.setGlobalTracerProvider({
      getTracer: () => ({ startActiveSpan, startSpan: boom }),
    });
    let calls = 0;
    await context.with(recording, async () => {
      assert.equal(
        await traceOperation('story.list', async () => ++calls),
        1,
        fault,
      );
      await assert.rejects(
        traceOperation('story.list', async () => {
          calls += 1;
          throw failure;
        }),
        (error) => error === failure,
        fault,
      );
    });
    assert.equal(calls, 2, fault);
  }
});
