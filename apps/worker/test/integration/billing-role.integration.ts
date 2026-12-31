// The role `billing` against the test broker and a real database, with a Stripe of the case's own:
// what each kind of message and each failure leaves behind. Needs RABBITMQ_TEST_URL,
// RABBITMQ_TEST_ADMIN_URL and DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { setTimeout as pause } from 'node:timers/promises';
import { onTestFinished, test } from 'vitest';
import { readWorkerConfig } from '../../src/config/env.rules.js';
import { AmqpConnectClient } from '../../src/host/amqp/amqp-connect.client.js';
import { AmqpQueueService } from '../../src/host/amqp/amqp-queue.service.js';
import { UnitObservationService } from '../../src/host/observation/unit-observation.service.js';
import { createBillingRole } from '../../src/roles/billing.module.js';
import { billingEnv } from '../fixtures/env.js';
import { gate } from '../fixtures/gate.js';
import { recordingLogger } from '../fixtures/logger.js';
import { DEAD_QUEUE, openQueues, WORK_QUEUE } from '../fixtures/queue.js';
import { relay } from '../fixtures/relay.js';
import { becomes } from '../fixtures/running-worker.js';
import { fakeStripe, openEvents } from '../fixtures/stripe-events.js';

const IGNORED = 'charge.succeeded';
const APPLIED = 'customer.subscription.updated';

async function setup(stripe = fakeStripe(404)) {
  const queues = await openQueues();
  const events = await openEvents();
  const database = await relay(new URL(events.database.urls.runtime));
  const { logger, records } = recordingLogger();
  const reports: string[] = [];
  const env = {
    ...billingEnv,
    DATABASE_URL: database.url,
    RABBITMQ_URL: queues.workerUrl,
  };
  const [chosen] = readWorkerConfig(env).roles;
  assert.ok(chosen?.name === 'billing');
  const role = await createBillingRole(
    env,
    chosen.settings,
    { log: (message) => void reports.push(message), logger },
    {
      createQueue: (settings) =>
        new AmqpQueueService(
          new AmqpConnectClient(),
          new UnitObservationService(logger),
          settings,
          'billing',
        ),
      createStripe: () => stripe.stripe,
    },
  );
  const source = await role.openSource();
  const ended = source.takeUnits();
  let isStopped = false;
  const stop = async () => {
    if (!isStopped) {
      isStopped = true;
      source.shutdown();
      await ended;
      await role.close();
      await source.close();
    }
  };
  onTestFinished(stop);
  await becomes(() => source.isServing(1), true, 10);
  const count = (msg: string) =>
    records().filter((record) => record.msg === msg).length;
  return {
    queues,
    events,
    database,
    records,
    reports,
    count,
    source,
    /** Stops the role; what it had not acknowledged is then back in the queue. */
    stop,
    ends: (msg: string, times: number) =>
      becomes(() => Promise.resolve(count(msg)), times, 15),
  };
}

test('BIL-202 WRK-103: two copies of a message at once are one claim and one effect, both acknowledged', async () => {
  const held = gate();
  const stripe = fakeStripe(404, held.passed);
  const { queues, events, ends, stop } = await setup(stripe);
  const body = await events.store('evt_twice', APPLIED);

  await queues.publish(body);
  await queues.publish(body);
  await ends('activity started', 2);
  await ends('activity completed', 1);
  held.open();
  await ends('activity completed', 2);

  assert.equal(stripe.calls.length, 1);
  assert.deepEqual(await events.read('evt_twice'), {
    processed: true,
    outcome: 'gone',
    attempts: 1,
    last_error: null,
  });
  await stop();
  assert.equal(await queues.take(WORK_QUEUE), false);
  assert.equal(await queues.take(DEAD_QUEUE), false);
});

test('BIL-202: a Stripe that fails costs one attempt for each delivery, and the row is left to the repair', async () => {
  const stripe = fakeStripe(500);
  const { queues, events, ends, records, stop } = await setup(stripe);

  await queues.publish(await events.store('evt_down', APPLIED));
  await ends('activity completed', 1);

  assert.equal(stripe.calls.length, 1);
  const row = await events.read('evt_down');
  assert.deepEqual(
    [row?.processed, row?.attempts, row?.last_error !== null],
    [false, 1, true],
  );
  assert.equal(
    records().filter((record) => record.msg === 'stripe event failed').length,
    1,
  );
  await stop();
  assert.equal(await queues.take(WORK_QUEUE), false);
  assert.equal(await queues.take(DEAD_QUEUE), false);
});

test('WRK-104: a message that cannot be read is a dead letter at once, and an unknown id is acknowledged', async () => {
  const { queues, ends, count, reports, stop } = await setup();

  await queues.publish('{"eventId":"not an id"}');
  await queues.publish('{"eventId":"evt_nobody"}');
  await ends('activity completed', 1);
  await becomes(() => queues.take(DEAD_QUEUE), true, 10);

  assert.equal(count('activity started'), 1);
  assert.deepEqual(reports, ['rabbitmq message rejected']);
  await stop();
  assert.equal(await queues.take(WORK_QUEUE), false);
});

test('WRK-104 MQ-7: a handler that always fails gets six deliveries and then one dead letter', async () => {
  const { queues, events, ends, records, count } = await setup();
  const body = await events.store('evt_broken', IGNORED);
  // The database answers, so intake goes on, but no claim can be made.
  await events.database.admin.query(
    'ALTER TABLE billing_event RENAME TO billing_event_gone',
  );

  await queues.publish(body);
  await ends('activity failed', 6);
  await becomes(() => queues.take(DEAD_QUEUE), true, 10);
  await pause(500);

  assert.equal(count('activity started'), 6);
  assert.deepEqual(
    records()
      .filter((record) => record.msg === 'activity failed')
      .map((record) => record.attempt),
    [1, 2, 3, 4, 5, 6],
  );
  assert.equal(await queues.take(DEAD_QUEUE), false);
}, 60_000);

test('WRK-109 WRK-14: without its database the role stops taking, at one delivery for each message in hand, and goes on after', async () => {
  const found = await setup();
  const { queues, events, database, count, reports, source, ends } = found;
  const body = await events.store('evt_waits', IGNORED);
  database.cut();

  await queues.publish(body);
  await becomes(
    () => Promise.resolve(reports.includes('rabbitmq intake paused')),
    true,
    15,
  );
  // Long enough for several looks at the database.
  await pause(5_000);
  assert.equal(count('activity started'), 1);
  assert.equal(await source.isServing(1), false);
  assert.equal((await events.read('evt_waits'))?.attempts, 0);

  await database.restore();
  await ends('activity completed', 1);

  assert.equal((await events.read('evt_waits'))?.processed, true);
  assert.equal(await source.isServing(1), true);
  await found.stop();
  assert.equal(await queues.take(DEAD_QUEUE), false);
}, 60_000);
