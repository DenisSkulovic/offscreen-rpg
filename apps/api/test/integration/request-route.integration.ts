// Which route a request is reported under, over the application with every optional
// module registered, the local-only inspection routes included. Requests are anonymous: a guard's refusal still
// comes after the route matched, so no operation or database is needed.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import { createLocalInspection } from '../../src/host/local-inspection.module.js';
import type { LocalAdmin } from '../../src/modules/admin/admin.module.js';
import type { DevInspection } from '../../src/modules/story-play/story-play.providers.js';
import { database, ORIGIN, withApp } from '../fixtures/api-app.js';
import { capturedLog } from '../fixtures/observation-log.js';
import { recordRequests } from '../fixtures/request-metrics.js';
import { stub } from '../fixtures/stub.js';

const ID = '11111111-1111-4111-8111-111111111111';
const OTHER = '22222222-2222-4222-8222-222222222222';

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
GET /api/admin/accounts/:userId/usage/freeze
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
GET /api/starters
GET /api/starters/:key
GET /api/stories
GET /api/stories/start-offer
GET /api/stories/starts/:clientKey
GET /api/stories/:storyId
GET /api/stories/:storyId/passages
GET /api/stories/:storyId/passages/:number
GET /api/stories/:storyId/passages/:number/library
GET /api/stories/:storyId/passages/:number/library/:documentId
GET /api/stories/:storyId/passages/:number/library/:documentId/history
GET /api/stories/:storyId/events
GET /api/stories/:storyId/prompts
POST /api/auth/sign-in/social
POST /api/auth/sign-out
POST /api/billing/checkout
POST /api/billing/portal
POST /api/billing/refresh
POST /api/billing/webhook
POST /api/stories
POST /api/stories/:storyId/passages/:number/choice
POST /api/stories/:storyId/attempts/:attemptId/retry
POST /api/stories/:storyId/steps/:stepId/setup
POST /api/stories/:storyId/prompt
POST /api/stories/:storyId/setups/:setup/keep
POST /api/stories/:storyId/setups/:setup/first-passage
PUT /api/admin/accounts/:userId/usage/allowance/:commandId
PUT /api/admin/accounts/:userId/usage/freeze/:commandId
PUT /api/admin/freeze/:commandId
`
  .trim()
  .split('\n');

type Reported = Readonly<{ method?: unknown; route?: unknown }>;

/** The staff routes: a closing app stops them and waits for none. */
const admin: LocalAdmin = {
  operations: stub<LocalAdmin['operations']>({
    stopAdmission: () => undefined,
    settled: () => Promise.resolve(),
  }),
  close: () => Promise.resolve(),
};

/** Sends one request and answers its status. */
type Call = (
  method: string,
  path: string,
  init?: { headers?: Record<string, string>; body?: string },
) => Promise<number>;

/**
 * Runs `run` against the whole application and returns one `{ method, route }` per metric
 * series with its count, and the terminal log records.
 */
async function observed(run: (call: Call) => Promise<void>) {
  const collect = recordRequests();
  const { lines, logger } = capturedLog();
  await withApp(
    {
      over: database({ checkConnection: () => Promise.resolve() }),
      logger,
      admin,
      billing: {
        secretKey: 'sk_test_route',
        // Nothing listens there, and nothing waits for it (API-135).
        brokerUrl: 'amqp://api:secret@127.0.0.1:1/billing',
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
          inspection: stub<DevInspection['inspection']>({}),
        },
      },
    },
    ({ fetch, url }) =>
      run(async (method, path, { headers, body } = {}) => {
        const response = await fetch(`${url}${path}`, {
          method,
          redirect: 'manual',
          headers: { origin: ORIGIN, ...headers },
          body: body ?? null,
        });
        await response.arrayBuffer();
        return response.status;
      }),
  );
  const points = (await collect()).map(({ attributes, count }) => ({
    method: attributes['http.request.method'],
    route: attributes['http.route'],
    count,
  }));
  const records = lines.filter(({ msg }) =>
    /^request (completed|failed|aborted)$/.test(String(msg)),
  );
  return { points, records, lines };
}

const total = (points: readonly { count: number }[]) =>
  points.reduce((sum, point) => sum + point.count, 0);

const named = ({ method, route }: Reported) =>
  `${String(method)} ${String(route)}`;

test('API-50 every listed route is reported by its template, not by its parameters', async () => {
  const { points, records, lines } = await observed(async (call) => {
    for (const entry of TEMPLATES) {
      const [method = '', template = ''] = entry.split(' ');
      await call(method, template.replace(/:[A-Za-z]+/g, ID));
    }
  });
  const expected = new Set(TEMPLATES);
  for (const reported of [points, records]) {
    assert.deepEqual(new Set(reported.map(named)), expected);
  }
  assert.equal(total(points), TEMPLATES.length);
  assert.equal(records.length, TEMPLATES.length);
  assert.ok(!JSON.stringify([points, lines]).includes(ID));
});

test('API-50 a request without a trustworthy listed route is reported without one', async () => {
  const { points, records, lines } = await observed(async (call) => {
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
      await call('DELETE', `/api/stories/${ID}`),
      await call('POST', '/api/stories', { headers: evil }),
      // Refused by the body parser that runs before any route.
      await call('POST', `/api/stories/${ID}/attempts/${OTHER}/retry`, {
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
