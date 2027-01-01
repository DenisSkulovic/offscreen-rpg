import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { test } from 'vitest';
import { z } from 'zod';
import type { BillingServices } from '@offscreen/billing';
import { declared } from '../../../test/fixtures/controller-route.js';
import { operations } from '../../../test/fixtures/controller-replies.js';
import { stub } from '../../../test/fixtures/stub.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import type { RefusalCode } from '../../http/problems/refusal.rules.js';
import type { AuthenticatedRequest } from '../auth/auth.guard.js';
import { BillingController } from './billing.controller.js';
import type { BillingRuntime } from './billing.providers.js';

const RETURN_URL = 'http://localhost:3000/account/billing';
const ACTOR = { userId: 'user-1', returnUrl: RETURN_URL };

function billing() {
  const { calls, reply, later } = operations();
  const controller = new BillingController({
    returnUrl: RETURN_URL,
    dispatcher: stub<BillingRuntime['dispatcher']>({}),
    services: stub<BillingServices>({
      membership: stub<BillingServices['membership']>({
        readBilling: later('readBilling'),
        refreshAccount: later('refreshAccount'),
      }),
      checkout: stub<BillingServices['checkout']>({
        startCheckout: later('startCheckout'),
        openPortal: later('openPortal'),
      }),
    }),
  });
  // The stub refuses a read of the body: no field names an account, a price or a customer.
  const request = stub<AuthenticatedRequest>({
    user: {
      id: 'user-1',
      name: 'Ada',
      email: 'ada@example.com',
      ownerTag: 't',
      accountTag: 'a',
    },
  });
  return { controller, request, calls, reply };
}

test("API-76 the view and its refresh act for the session's user and answer what Billing gives", async () => {
  for (const [route, operation] of [
    ['read', 'readBilling'],
    ['refresh', 'refreshAccount'],
  ] as const) {
    const { controller, request, calls, reply } = billing();
    assert.equal(await controller[route](request), reply.value, route);
    assert.deepEqual(calls, [[operation, 'user-1']]);
  }
});

const REDIRECTS = [
  ['checkout', 'startCheckout'],
  ['portal', 'openPortal'],
] as const;

test("API-76 checkout and portal answer the Stripe URL for the session's user and the Web membership page", async () => {
  for (const [route, operation] of REDIRECTS) {
    const { controller, request, calls, reply } = billing();
    reply.value = { kind: 'redirect', url: 'https://stripe.example/s' };
    assert.deepEqual(await controller[route](request), {
      url: 'https://stripe.example/s',
    });
    assert.deepEqual(calls, [[operation, ACTOR]]);
  }
});

test('API-76 each outcome without a URL is its refusal, on checkout and portal', async () => {
  const outcomes: [string, RefusalCode][] = [
    ['already_subscribed', 'already_subscribed'],
    ['no_customer', 'no_customer'],
    ['retry_later', 'retry_later'],
    ['ending', 'membership_ending'],
    ['failed', 'billing_failed'],
  ];
  for (const [route] of REDIRECTS) {
    for (const [kind, code] of outcomes) {
      const { controller, request, reply } = billing();
      reply.value = { kind, code: 'unexpected_session' };
      await assert.rejects(controller[route](request), (error) => {
        assert.ok(error instanceof RefusalError);
        assert.equal(error.code, code, `${route} ${kind}`);
        return true;
      });
    }
  }
});

test('API-23 API-35 API-76 the account routes require the owner tag, answer 200 and keep the view private', () => {
  for (const [route, status, headers] of [
    ['read', undefined, { 'Cache-Control': 'private, no-store' }],
    ['checkout', 200, {}],
    ['portal', 200, {}],
    ['refresh', 200, {}],
  ] as const) {
    assert.deepEqual(
      declared(BillingController, route),
      { status, headers, guards: ['OwnerTagGuard'] },
      route,
    );
  }
});

/** What the published description says a refresh answers. */
const publishedRefresh = z.object({
  paths: z.object({
    '/api/billing/refresh': z.object({
      post: z.object({
        responses: z.object({
          '200': z.object({
            content: z.object({
              'application/json': z.object({
                schema: z.object({ required: z.array(z.string()) }),
              }),
            }),
          }),
        }),
      }),
    }),
  }),
});

test('API-97 a refresh that Stripe did not confirm says so', async () => {
  const { controller, request, reply } = billing();
  reply.value = { unconfirmed: true };
  assert.deepEqual(await controller.refresh(request), { unconfirmed: true });

  const { paths } = publishedRefresh.parse(
    JSON.parse(readFileSync('openapi.json', 'utf8')),
  );
  const answer = paths['/api/billing/refresh'].post.responses['200'];
  const { required } = answer.content['application/json'].schema;
  assert.ok(required.includes('unconfirmed'), required.join(', '));
});
