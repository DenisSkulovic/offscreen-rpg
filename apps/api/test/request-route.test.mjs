// Which route a request is reported under, over the built application with every optional
// module registered, the local-only inspection routes included. Requests are anonymous unless a test signs in: a guard's refusal still
// comes after the route matched, so no operation or database is needed.
import assert from 'node:assert/strict';
import { Buffer } from 'node:buffer';
import { test } from 'node:test';
import { metrics } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import { createAuth, deriveOwnerTag } from '@offscreen/authn';
import { createLogger } from '@offscreen/observability';
import { createApp } from '../dist/src/app.js';
import { createLocalInspection } from '../dist/src/bootstrap/local-inspection.js';
import { readInspectionConfig } from '../dist/src/config/env.schema.js';

const ORIGIN = 'http://localhost:3000';
const IDS = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
];

/** Every route the API registers, which is what telemetry may name. */
const TEMPLATES = `
GET /healthz/live
GET /healthz/ready
GET /api/me
GET /api/auth/callback/github
GET /api/admin/me
GET /api/admin/accounts
GET /api/admin/accounts/:userId
GET /api/admin/accounts/:userId/usage
GET /api/collections
GET /api/collections/:collectionId/editions/:edition/documents
GET /api/collections/:collectionId/editions/:edition/documents/:documentId
GET /api/dev/capabilities
GET /api/dev/stories/:storyId/events
GET /api/dev/stories/:storyId/workbench
GET /api/dev/stories/:storyId/attempts/:attemptId/events
GET /api/storyteller/profiles
GET /api/creative-settings/options
GET /api/starter/templates
GET /api/starter/experiences
GET /api/stories/home
GET /api/stories
GET /api/stories/:storyId/archive
GET /api/stories/:storyId/archive/:publicationId/documents/:documentId
GET /api/stories/:storyId/archive/:publicationId/documents/:documentId/history
GET /api/stories/launches/:launchId
GET /api/stories/:storyId
GET /api/stories/:storyId/operations/:operationId
GET /api/stories/:storyId/publications
GET /api/stories/:storyId/publications/:sequence
GET /api/stories/:storyId/events
POST /api/auth/sign-in/social
POST /api/auth/sign-out
POST /api/stories/launch-quotes
POST /api/stories/:storyId/quotes
PUT /api/admin/accounts/:userId/usage/allowance/:commandId
PUT /api/stories/launches/:launchId
PUT /api/stories/:storyId/decisions/:operationId
PUT /api/stories/:storyId/opening-start/:operationId
PUT /api/stories/:storyId/retries/:operationId
`
  .trim()
  .split('\n');

class CollectingReader extends MetricReader {
  async onForceFlush() {
    void 0;
  }
  async onShutdown() {
    void 0;
  }
}

/**
 * Runs `run` against the whole application and returns one `{ method, route, status,
 * outcome }` per metric series with its count, and the terminal log records.
 */
async function observed(run, { signedIn = false, devOperations } = {}) {
  const reader = new CollectingReader();
  metrics.disable();
  metrics.setGlobalMeterProvider(new MeterProvider({ readers: [reader] }));
  const lines = [];
  const logger = createLogger(
    { serviceName: 'game-api' },
    { write: (line) => lines.push(JSON.parse(line)) },
  );
  const database = {
    close: async () => {
      void 0;
    },
    db: {},
    checkConnection: async () => {
      void 0;
    },
  };
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'request-route-placeholder-secret-12345',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  const user = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };
  if (signedIn) {
    auth.api.getSession = async () => ({ user, session: { id: 's-1' } });
  }
  const app = await createApp(database, auth, ORIGIN, {
    logger,
    admin: {
      operations: {},
      close: async () => {
        void 0;
      },
    },
    storyArchive: {},
    localInspection: createLocalInspection(devOperations),
    story: {
      keys: { current: { kid: 'k', key: Buffer.alloc(32) }, previous: [] },
      quoteTtlSeconds: 600,
      release: { listTemplates: () => [], listExperiences: () => [] },
      subscriber: {
        subscribe: async () => async () => {
          void 0;
        },
      },
      inspection: readInspectionConfig({
        OFFSCREEN_DEPLOYMENT: 'development-poc',
      }),
    },
  });
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  const call = async (method, path, { headers, body, signal } = {}) => {
    const response = await fetch(`${url}${path}`, {
      method,
      redirect: 'manual',
      headers: { origin: ORIGIN, ...headers },
      body,
      signal,
    });
    await response.arrayBuffer();
    return response.status;
  };
  const terminal = () =>
    lines.filter((line) =>
      /^request (completed|failed|aborted)$/.test(line.msg),
    );
  try {
    await run({
      call,
      url,
      terminal,
      owner: deriveOwnerTag(auth.ownerTagKey, user.id, 's-1'),
    });
  } finally {
    await app.close();
  }
  const { resourceMetrics } = await reader.collect();
  const points = resourceMetrics.scopeMetrics
    .flatMap((scope) => scope.metrics)
    .flatMap((metric) => metric.dataPoints)
    .map(({ attributes, value }) => ({
      method: attributes['http.request.method'],
      route: attributes['http.route'],
      status: attributes['http.response.status_code'],
      outcome: attributes['offscreen.http.outcome'],
      count: value.count,
    }));
  return { points, records: terminal(), lines };
}

const total = (points) => points.reduce((sum, point) => sum + point.count, 0);

const pathOf = (template, id) => template.replace(/:[A-Za-z]+/g, id);

test('API-50 every listed route is reported by its template, whatever its parameters', async () => {
  const { points, records, lines } = await observed(async ({ call }) => {
    for (const id of IDS) {
      for (const entry of TEMPLATES) {
        const [method, template] = entry.split(' ');
        await call(method, pathOf(template, id));
      }
    }
  });
  const expected = new Set(TEMPLATES);
  for (const reported of [points, records]) {
    assert.deepEqual(
      new Set(reported.map(({ method, route }) => `${method} ${route}`)),
      expected,
    );
  }
  assert.equal(total(points), TEMPLATES.length * IDS.length);
  assert.equal(records.length, TEMPLATES.length * IDS.length);
  const text = JSON.stringify([points, lines]);
  for (const id of IDS) assert.ok(!text.includes(id), id);
});

test('API-50 a request without a trustworthy listed route is reported without one', async () => {
  const { points, records, lines } = await observed(async ({ call }) => {
    const json = { 'content-type': 'application/json' };
    const evil = { origin: 'http://evil.example' };
    const statuses = [
      await call('GET', '/api/SECRET-UNMATCHED?token=SECRET-QUERY'),
      await call('GET', '/SECRET-UNMATCHED'),
      await call('GET', '/api/me/'),
      await call('GET', '/API/me'),
      // HEAD is answered by the GET route, which is not listed for HEAD.
      await call('HEAD', '/healthz/live'),
      await call('HEAD', '/api/me'),
      await call('OPTIONS', '/api/me'),
      await call('DELETE', `/api/stories/${IDS[0]}`),
      await call('POST', '/api/stories/launch-quotes', { headers: evil }),
      // Refused by the body parser that runs before any route.
      await call('PUT', `/api/stories/${IDS[0]}/decisions/${IDS[1]}`, {
        headers: json,
        body: '{SECRET-BODY',
      }),
    ];
    assert.deepEqual(statuses.slice(-2), [403, 400]);
  });
  assert.equal(total(points), 10);
  assert.equal(records.length, 10);
  for (const reported of [...points, ...records]) {
    assert.equal(reported.route, undefined, JSON.stringify(reported));
  }
  assert.ok(!JSON.stringify([points, lines]).includes('SECRET'));
});

test("API-50 a refusal by a route's own parser is reported under that route", async () => {
  const { records } = await observed(async ({ call }) => {
    const headers = { 'content-type': 'application/json' };
    await call('POST', '/api/auth/sign-out', { headers, body: '{' });
    await call('POST', '/api/stories/launch-quotes', {
      headers: { ...headers, cookie: 'x.session_token=1' },
      body: '{',
    });
  });
  assert.deepEqual(
    records.map(({ route, status }) => [route, status]),
    [
      ['/api/auth/sign-out', 400],
      ['/api/stories/launch-quotes', 400],
    ],
  );
});

for (const [name, status, openDevStream] of [
  [
    'before the headers',
    undefined,
    (opened) => () => {
      opened();
      return new Promise(() => {
        void 0;
      });
    },
  ],
  [
    'from an open stream',
    200,
    (opened) => async () => {
      let end;
      const ended = new Promise((resolve) => (end = resolve));
      return {
        close: () => end(),
        [Symbol.asyncIterator]: () => ({
          next: async () => {
            opened();
            await ended;
            return { done: true };
          },
        }),
      };
    },
  ],
]) {
  test(`API-49 API-50 a disconnect ${name} keeps the route and is recorded once`, async () => {
    let opened;
    const reached = new Promise((resolve) => (opened = resolve));
    const { points, records } = await observed(
      async ({ url, owner, terminal }) => {
        const leaving = new AbortController();
        const request = fetch(
          `${url}/api/dev/stories/${IDS[0]}/events?owner=${owner}`,
          {
            headers: { cookie: 'x.session_token=1' },
            signal: leaving.signal,
          },
        ).then((response) => response.text());
        await Promise.all([
          reached,
          status ? new Promise((resolve) => setTimeout(resolve, 100)) : null,
        ]);
        leaving.abort();
        await assert.rejects(request, { name: 'AbortError' });
        for (let i = 0; i < 100 && terminal().length === 0; i++) {
          await new Promise((resolve) => setTimeout(resolve, 20));
        }
      },
      {
        signedIn: true,
        devOperations: { openDevStream: openDevStream(opened) },
      },
    );
    assert.deepEqual(points, [
      {
        method: 'GET',
        route: '/api/dev/stories/:storyId/events',
        status,
        outcome: 'aborted',
        count: 1,
      },
    ]);
    assert.deepEqual(
      records.map((r) => [r.msg, r.route, r.status]),
      [['request aborted', '/api/dev/stories/:storyId/events', status]],
    );
  });
}
