// Which route a request is reported under, over the built application with every optional
// module registered, the local-only inspection routes included. Requests are anonymous: a guard's refusal still
// comes after the route matched, so no operation or database is needed.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { metrics } from '@opentelemetry/api';
import { MeterProvider, MetricReader } from '@opentelemetry/sdk-metrics';
import { createAuthnServices } from '@offscreen/authn';
import { createLogger } from '@offscreen/observability';
import { createApp } from '../../dist/src/app.js';
import { createLocalInspection } from '../../dist/src/host/local-inspection.module.js';
import { inMemory } from '../fixtures/in-memory.mjs';

const ORIGIN = 'http://localhost:3000';
const IDS = [
  '11111111-1111-4111-8111-111111111111',
  '22222222-2222-4222-8222-222222222222',
];

/** The routes telemetry may name (`ROUTES` in `src/observation/request-outcome.rules.ts`). */
const TEMPLATES = `
GET /healthz/live
GET /healthz/ready
GET /api/me
GET /api/auth/callback/github
GET /api/admin/me
GET /api/admin/accounts
GET /api/admin/accounts/:userId
GET /api/admin/accounts/:userId/usage
GET /api/admin/accounts/:userId/usage/spending
GET /api/admin/usage-accounts
GET /api/admin/freeze
GET /api/billing
GET /api/collections
GET /api/collections/:collectionId/editions/:edition/documents
GET /api/collections/:collectionId/editions/:edition/documents/:documentId
GET /api/dev/capabilities
GET /api/dev/stories/:storyId/steps
GET /api/dev/stories/:storyId/passages/:number/changes
GET /api/dev/stories/:storyId/events
GET /api/storyteller/profiles
GET /api/starter/templates
GET /api/stories
GET /api/stories/start-offer
GET /api/stories/starts/:clientKey
GET /api/stories/:storyId
GET /api/stories/:storyId/passages
GET /api/stories/:storyId/passages/:number
GET /api/stories/:storyId/passages/:number/illustration
GET /api/stories/:storyId/passages/:number/library
GET /api/stories/:storyId/passages/:number/library/:documentId
GET /api/stories/:storyId/passages/:number/library/:documentId/history
GET /api/stories/:storyId/events
POST /api/auth/sign-in/social
POST /api/auth/sign-out
POST /api/billing/checkout
POST /api/billing/portal
POST /api/billing/refresh
POST /api/billing/webhook
POST /api/stories
POST /api/stories/:storyId/passages/:number/choice
POST /api/stories/:storyId/passages/:number/illustration
POST /api/stories/:storyId/attempts/:attemptId/retry
PUT /api/admin/accounts/:userId/usage/allowance/:commandId
PUT /api/admin/accounts/:userId/usage/freeze/:commandId
PUT /api/admin/freeze/:commandId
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
async function observed(run) {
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
  const { auth, sessions } = createAuthnServices(database.db, {
    origin: ORIGIN,
    secret: 'request-route-placeholder-secret-12345',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  const app = await createApp(database, { auth, sessions }, ORIGIN, {
    logger,
    admin: {
      operations: {},
      close: async () => {
        void 0;
      },
    },
    storyArchive: {},
    billing: {
      secretKey: 'sk_test_route',
      webhookSecret: 'whsec_route',
      offer: {
        offerId: 'membership-monthly',
        interval: 'month',
        quantity: 1,
        stripePriceId: 'price_route',
      },
    },
    localInspection: createLocalInspection(),
    story: {
      dev: {
        inspectors: [],
        inspection: {
          events: async () => ({ refused: 'not_found' }),
        },
      },
    },
  });
  const { fetch, url } = await inMemory(app);
  const call = async (method, path, { headers, body } = {}) => {
    const response = await fetch(`${url}${path}`, {
      method,
      redirect: 'manual',
      headers: { origin: ORIGIN, ...headers },
      body,
    });
    await response.arrayBuffer();
    return response.status;
  };
  const terminal = () =>
    lines.filter((line) =>
      /^request (completed|failed|aborted)$/.test(line.msg),
    );
  try {
    await run({ call });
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

test('API-50 every listed route is reported by its template, not by its parameters', async () => {
  const [id] = IDS;
  const { points, records, lines } = await observed(async ({ call }) => {
    for (const entry of TEMPLATES) {
      const [method, template] = entry.split(' ');
      await call(method, pathOf(template, id));
    }
  });
  const expected = new Set(TEMPLATES);
  for (const reported of [points, records]) {
    assert.deepEqual(
      new Set(reported.map(({ method, route }) => `${method} ${route}`)),
      expected,
    );
  }
  assert.equal(total(points), TEMPLATES.length);
  assert.equal(records.length, TEMPLATES.length);
  assert.ok(!JSON.stringify([points, lines]).includes(id));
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
      await call('POST', '/api/stories', { headers: evil }),
      // Refused by the body parser that runs before any route.
      await call('POST', `/api/stories/${IDS[0]}/attempts/${IDS[1]}/retry`, {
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
