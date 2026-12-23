// Operation child spans over the built application with the real telemetry startup. The
// Collector address answers nothing, so spans are read where the application hands them to
// the export queue.
// Own process (node --test runs each file separately): telemetry is process-global.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { startTelemetry } from '@offscreen/observability/startup';
import {
  isApiSpan,
  isOperationSpan,
  isRequestSpan,
} from '../../dist/src/observation/span-admission.rules.js';
import { OPERATION_NAMES } from '../../dist/src/observation/operation-trace.types.js';
import { inMemory, settle } from '../fixtures/in-memory.mjs';

const ended = [];
startTelemetry({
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
// Never shut down: a flush would only wait for a Collector that no unit test has.

// Imported after telemetry started, as `start-api.ts` does.
const { SpanStatusCode } = await import('@opentelemetry/api');
const { createAuthnServices, deriveOwnerTag } =
  await import('@offscreen/authn');
const { createLogger } = await import('@offscreen/observability');
const { createApp } = await import('../../dist/src/app.js');

const ORIGIN = 'http://localhost:3000';
const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';
const USER = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };
const admitted = { status: 'admitted', storyId: ID };
const START = [
  'POST',
  'stories',
  { clientKey: 'k1', mode: 'live', maximum: '1', prompt: 'Begin.' },
  ['story.start'],
];
const ILLUSTRATE = [
  'POST',
  `stories/${ID}/passages/1/illustration`,
  { maximum: '1' },
  ['story.illustrate'],
];
const CHOOSE = [
  'POST',
  `stories/${ID}/passages/1/choice`,
  { option: 0, maximum: '1' },
  ['story.choose'],
];
const RETRY = [
  'POST',
  `stories/${ID}/attempts/${OTHER}/retry`,
  { maximum: '1' },
  ['story.retry'],
];

async function until(condition) {
  for (let i = 0; i < 200 && !condition(); i++) {
    await settle();
  }
  assert.ok(condition(), 'timed out');
}

/** The real app with a signed-in session and a Story Play that does no work. */
async function withApp(storyPlay, run) {
  const lines = [];
  const database = {
    close: async () => {
      void 0;
    },
    db: {},
  };
  const { auth, sessions } = createAuthnServices(database.db, {
    origin: ORIGIN,
    secret: 'operation-trace-placeholder-secret-12345',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  auth.api.getSession = async () => ({ user: USER, session: { id: 's-1' } });
  const app = await createApp(database, { auth, sessions }, ORIGIN, {
    logger: createLogger(
      { serviceName: 'game-api' },
      { write: (line) => lines.push(JSON.parse(line)) },
    ),
    story: {
      storyPlay: {
        commands: {
          start: async () => admitted,
          choose: async () => admitted,
          retry: async () => admitted,
          ...storyPlay,
        },
        illustrations: { request: async () => admitted },
        reading: { readStart: async () => ({ state: 'not_found' }) },
      },
    },
  });
  const { fetch, url } = await inMemory(app);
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
    await run({ call, lines });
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

test('API-51 every instrumented route has its session check and its operation as children', async () => {
  const seen = new Set();
  await withApp({}, async ({ call }) => {
    for (const [method, path, body, operations] of [
      ['GET', 'me', undefined, []],
      START,
      CHOOSE,
      RETRY,
      ILLUSTRATE,
    ]) {
      const result = await traceOf(() => call(method, path, body));
      assert.ok(result.status < 300, `${method} ${path} ${result.status}`);
      assert.deepEqual(result.names, ['auth.verify_session', ...operations]);
      for (const [name, outcome, code] of result.outcomes) {
        assert.deepEqual([outcome, code], ['returned', 0], name);
        seen.add(name);
      }
    }
  });
  assert.deepEqual([...seen].sort(), [...OPERATION_NAMES].sort());
});

test('API-51 a returned refusal is returned; a thrown failure is an error without detail', async () => {
  let result = async () => ({ refused: 'out_of_date' });
  await withApp({ choose: () => result() }, async ({ call, lines }) => {
    const [method, path, body] = CHOOSE;
    const put = () => call(method, path, body);
    const refused = await traceOf(put);
    assert.equal(refused.status, 409);
    assert.deepEqual(refused.outcomes, [
      ['auth.verify_session', 'returned', SpanStatusCode.UNSET],
      ['story.choose', 'returned', SpanStatusCode.UNSET],
    ]);

    result = async () => {
      throw new Error('SECRET-EXCEPTION');
    };
    const failed = await traceOf(put);
    assert.equal(failed.status, 500);
    assert.deepEqual(failed.outcomes[1], [
      'story.choose',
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
    assert.ok(lines.some((line) => line.msg === 'request exception'));
    assert.ok(!JSON.stringify(lines).includes('SECRET'));
  });
});

test('API-51 overlapping requests keep their own children', async () => {
  const gates = {};
  const gated = (name) => () =>
    new Promise((resolve) => (gates[name] = () => resolve(admitted)));
  await withApp(
    { start: gated('start'), retry: gated('retry') },
    async ({ call }) => {
      const from = ended.length;
      const first = call(...START.slice(0, 3));
      await until(() => gates.start);
      const second = call(...RETRY.slice(0, 3));
      await until(() => gates.retry);
      gates.start();
      await first;
      gates.retry();
      await second;
      await until(() => ended.slice(from).filter(isRequestSpan).length === 2);
      const spans = ended.slice(from);
      for (const [route, operation] of [
        ['POST /api/stories', 'story.start'],
        ['POST /api/stories/:storyId/attempts/:attemptId/retry', 'story.retry'],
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
      choose: () =>
        new Promise((resolve) => (finish = () => resolve(admitted))),
    },
    async ({ call }) => {
      const from = ended.length;
      const leaving = new AbortController();
      const [method, path, body] = CHOOSE;
      const post = call(method, path, body, leaving.signal);
      await until(() => finish);
      leaving.abort();
      await assert.rejects(post, { name: 'AbortError' });
      await until(() => ended.slice(from).some(isRequestSpan));
      const choose = () =>
        ended.slice(from).find((span) => span.name === 'story.choose');
      assert.equal(choose(), undefined);
      finish();
      await until(() => choose() !== undefined);
      assert.equal(
        choose().attributes['offscreen.operation.outcome'],
        'returned',
      );
    },
  );
});
