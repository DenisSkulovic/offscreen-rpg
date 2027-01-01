// The dispatcher against a real broker with the topology of a release.
import * as root from '@offscreen/billing';
import { expect, onTestFinished, test, vi } from 'vitest';
import { openQueues, relay } from '../fixtures/broker.js';

const WARNING = 'billing event dispatch failed';
const SOON = { timeout: 10_000, interval: 50 };

function dispatcher(url: string) {
  const warnings: unknown[][] = [];
  const dispatch = root.createBillingEventDispatcher({
    url,
    logger: { warn: (...values: unknown[]) => void warnings.push(values) },
  });
  onTestFinished(() => dispatch.close());
  /** Hands the id over until it is taken: the connection opens in the background. */
  const handOver = (eventId: string) =>
    vi.waitFor(async () => {
      warnings.length = 0;
      await dispatch.dispatchEvent(eventId);
      expect(warnings).toStrictEqual([]);
    }, SOON);
  return { dispatch, handOver, warnings };
}

test('BIL-199 BIL-201 an id arrives confirmed, persistent and with nothing else of the event', async () => {
  const queues = await openQueues();
  const { handOver } = dispatcher(queues.url);

  await handOver('evt_1');

  const message = await queues.take();
  expect(message?.body).toBe('{"eventId":"evt_1"}');
  expect(message?.exchange).toBe('billing.events');
  expect(message?.routingKey).toBe('stripe.event.received');
  expect(message?.properties).toMatchObject({
    messageId: 'evt_1',
    contentType: 'application/json',
    deliveryMode: 2,
  });
});

test('BIL-200 a message the broker cannot route is one fixed warning', async () => {
  const queues = await openQueues();
  const { dispatch, handOver, warnings } = dispatcher(queues.url);
  await handOver('evt_1');
  await queues.removeWorkQueue();

  await dispatch.dispatchEvent('evt_2');

  expect(warnings).toStrictEqual([[WARNING]]);
});

test('BIL-200 BIL-204 while the broker is gone each id warns once, and it is taken again once the broker is back', async () => {
  const queues = await openQueues();
  const broker = await relay(queues.url);
  const { dispatch, handOver, warnings } = dispatcher(broker.url);
  await handOver('evt_1');
  broker.cut();

  await dispatch.dispatchEvent('evt_lost');
  expect(warnings).toStrictEqual([[WARNING]]);

  await broker.restore();
  await handOver('evt_2');

  const bodies = [await queues.take(), await queues.take()].map(
    (message) => message?.body,
  );
  expect(bodies).toStrictEqual(['{"eventId":"evt_1"}', '{"eventId":"evt_2"}']);
  expect(await queues.take()).toBeUndefined();
});

test('BIL-204 closing twice ends a dispatcher whose broker has never answered', async () => {
  const { dispatch } = dispatcher('amqp://api:secret@127.0.0.1:1/billing');

  await dispatch.close();
  await dispatch.close();
  await dispatch.dispatchEvent('evt_1');
});
