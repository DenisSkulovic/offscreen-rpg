import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'vitest';
import { Reflector } from '@nestjs/core';
import { ExecutionContextHost } from '@nestjs/core/helpers/execution-context-host.js';
import type { BillingServices } from '@offscreen/billing';
import type { Logger } from '@offscreen/observability';
import type { Response } from 'express';
import {
  declared,
  handlerOf,
} from '../../../test/fixtures/controller-route.js';
import { incoming } from '../../../test/fixtures/http-exchange.js';
import { stub } from '../../../test/fixtures/stub.js';
import { RefusalError } from '../../http/problems/refusal.errors.js';
import { OperationTraceClient } from '../../observation/operation-trace.client.js';
import { AuthGuard } from '../auth/auth.guard.js';
import { AuthOperations } from '../auth/auth-operations.state.js';
import type { SessionCheckService } from '../auth/session-check.service.js';
import { BillingWebhookController } from './billing-webhook.controller.js';
import type { BillingRuntime } from './billing.providers.js';

type Events = BillingServices['stripeEvents'];
type Received = Awaited<ReturnType<Events['receiveEvent']>>;

const BODY = Buffer.from('{ "id": "evt_1" }');
const turn = () => new Promise((resolve) => setImmediate(resolve));

function webhook({
  received = { kind: 'accepted', eventId: 'evt_1', duplicate: false },
  processing = () => Promise.resolve(),
  storing,
  logged = true,
}: {
  received?: Received;
  processing?: () => Promise<void>;
  storing?: Error;
  logged?: boolean;
} = {}) {
  const calls: unknown[][] = [];
  const warnings: unknown[] = [];
  const operations = new AuthOperations();
  const billing: BillingRuntime = {
    returnUrl: 'unused',
    logger: logged
      ? stub<Logger>({
          warn: (message: unknown) => void warnings.push(message),
        })
      : undefined,
    services: stub<BillingServices>({
      stripeEvents: stub<Events>({
        receiveEvent: (body, signature) => {
          calls.push(['receive', body, signature]);
          return storing ? Promise.reject(storing) : Promise.resolve(received);
        },
        processEvent: async (eventId) => {
          calls.push(['process', eventId]);
          await processing();
          return { kind: 'skipped' };
        },
      }),
    }),
  };
  const controller = new BillingWebhookController(billing, operations);
  const finished = new EventEmitter();
  const response = stub<Response>(finished as object as Partial<Response>);
  const deliver = (body: unknown, signature?: string) => {
    function header(name: 'set-cookie'): string[] | undefined;
    function header(name: string): string | undefined;
    function header(name: string): string | string[] | undefined {
      return name === 'stripe-signature' ? signature : undefined;
    }
    return controller.receive(incoming({ body, header }), response);
  };
  return { deliver, finished, calls, warnings, operations };
}

const refusal = (code: string) => (error: unknown) =>
  error instanceof RefusalError && error.code === code;

test('API-70 API-77 the raw bytes and the signature header reach Billing unparsed', async () => {
  for (const signature of ['t=1,v1=x', undefined]) {
    const { deliver, calls } = webhook();
    await deliver(BODY, signature);
    assert.deepEqual(calls, [['receive', BODY, signature]]);
    assert.equal(calls[0]?.[1], BODY);
  }
});

test('API-77 a body that did not arrive raw is refused before Billing', async () => {
  for (const body of [{ id: 'evt_1' }, '{}', undefined]) {
    const { deliver, calls } = webhook();
    await assert.rejects(deliver(body), refusal('unsupported_media_type'));
    assert.deepEqual(calls, []);
  }
});

test('API-70 API-77 an invalid signature or a live event is refused with that code and never processed', async () => {
  for (const code of ['invalid_signature', 'livemode_refused'] as const) {
    const { deliver, finished, calls } = webhook({
      received: { kind: 'refused', code },
    });
    await assert.rejects(deliver(BODY), refusal(code));
    finished.emit('finish');
    await turn();
    assert.equal(calls.length, 1);
  }
});

test('API-71 API-77 an event that cannot be stored is not acknowledged', async () => {
  const failure = new Error('database down');
  const { deliver, finished } = webhook({ storing: failure });
  await assert.rejects(deliver(BODY), failure);
  assert.equal(finished.listenerCount('finish'), 0);
});

test('API-71 API-92 a stored event is acknowledged and processed only once the response has finished', async () => {
  const { deliver, finished, calls } = webhook({
    processing: () => new Promise<void>(() => undefined),
  });
  assert.deepEqual(await deliver(BODY), { received: true });
  await turn();
  assert.equal(calls.length, 1);
  finished.emit('finish');
  assert.deepEqual(calls[1], ['process', 'evt_1']);
});

test('API-92 a failure to process is one fixed warning, with or without a logger', async () => {
  for (const logged of [true, false]) {
    const { deliver, finished, warnings } = webhook({
      processing: () => Promise.reject(new Error('SECRET')),
      logged,
    });
    await deliver(BODY);
    finished.emit('finish');
    await turn();
    assert.deepEqual(
      warnings,
      logged ? ['billing event processing failed'] : [],
    );
  }
});

test('API-58 a stop waits for the event being processed, also one acknowledged after it began', async () => {
  let processed: () => void = () => undefined;
  const { deliver, finished, operations } = webhook({
    processing: () => new Promise<void>((resolve) => (processed = resolve)),
  });
  await deliver(BODY);
  operations.beforeApplicationShutdown();
  finished.emit('finish');
  let stopped = false;
  const stopping = operations.settled().then(() => (stopped = true));
  await turn();
  assert.equal(stopped, false);
  processed();
  await stopping;
});

test('API-77 the webhook needs no session and no owner tag, and answers 200', async () => {
  // A session check that refuses every member: the guard must not look anything up.
  const guard = new AuthGuard(
    stub<SessionCheckService>({}),
    new Reflector(),
    new OperationTraceClient(),
  );
  const context = new ExecutionContextHost(
    [],
    BillingWebhookController,
    handlerOf(BillingWebhookController, 'receive'),
  );
  assert.equal(await guard.canActivate(context), true);
  assert.deepEqual(declared(BillingWebhookController, 'receive'), {
    status: 200,
    headers: {},
    guards: [],
  });
});
