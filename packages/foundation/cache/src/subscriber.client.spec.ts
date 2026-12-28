import { EventEmitter } from 'node:events';

import { expect, test, vi } from 'vitest';

import { createRedisClient } from './command.module.js';
import type { RedisReport } from './connection-report.state.js';
import { SubscriberClient } from './subscriber.client.js';
import { createSubscriber } from './subscriber.module.js';

type Deliver = (message: string, channel: string) => void;

/** The SDK's Pub/Sub connection as the subscriber uses it. */
class StubConnection extends EventEmitter {
  isOpen = false;
  isReady = false;
  isDestroyed = false;
  refusal: Error | undefined;
  readonly channels = new Map<string, Set<Deliver>>();
  readonly patterns = new Map<string, Set<Deliver>>();
  /** While set, the server has not yet confirmed a subscription. */
  confirmation: Promise<void> | undefined;

  connect() {
    this.isOpen = true;
    this.reconnect();
    return Promise.resolve(this);
  }
  /** The SDK has its subscriptions back when it says `ready`. */
  reconnect() {
    this.isReady = true;
    this.emit('ready');
  }
  subscribe(channel: string, on: Deliver) {
    return this.add(this.channels, channel, on);
  }
  unsubscribe(channel: string, on: Deliver) {
    this.channels.get(channel)?.delete(on);
    return Promise.resolve();
  }
  pSubscribe(pattern: string, on: Deliver) {
    return this.add(this.patterns, pattern, on);
  }
  pUnsubscribe(pattern: string, on: Deliver) {
    this.patterns.get(pattern)?.delete(on);
    return Promise.resolve();
  }
  destroy() {
    this.isDestroyed = true;
    this.isOpen = false;
    this.isReady = false;
  }
  publish(channel: string, message: string) {
    for (const on of this.channels.get(channel) ?? []) {
      on(message, channel);
    }
  }
  /** A message on `channel`, which matches the subscribed `pattern`. */
  publishMatched(pattern: string, channel: string, message: string) {
    for (const on of this.patterns.get(pattern) ?? []) {
      on(message, channel);
    }
  }
  private add(
    subscribed: Map<string, Set<Deliver>>,
    name: string,
    on: Deliver,
  ) {
    if (this.refusal) {
      return Promise.reject(this.refusal);
    }
    const listeners = subscribed.get(name) ?? new Set();
    subscribed.set(name, listeners.add(on));
    return this.confirmation ?? Promise.resolve();
  }
}

/** A subscriber over a stubbed connection, and the client it was made from. */
function setup({
  report = () => undefined,
}: { report?: (word: RedisReport) => undefined } = {}) {
  const client = createRedisClient('redis://cache:pw@redis.test', report);
  const connection = new StubConnection();
  const duplicate = vi.fn((_options: unknown) => connection);
  Object.defineProperty(client, 'duplicate', { value: duplicate });
  return {
    client,
    connection,
    duplicate,
    subscriber: new SubscriberClient(client, report),
  };
}

/** The same, connected. */
async function setupConnected(given?: {
  report?: (word: RedisReport) => undefined;
}) {
  const made = setup(given);
  await made.subscriber.connect();
  return made;
}

test('CA-10 creating a subscriber opens no connection', () => {
  const { client, connection } = setup();

  const subscriber = createSubscriber(client, () => undefined);

  expect(subscriber).toBeInstanceOf(SubscriberClient);
  expect(connection.isReady).toBe(false);
  expect(client.isOpen).toBe(false);
});

test('CA-10 connect opens the own connection and none of the client it was made from', async () => {
  const { client, connection, subscriber } = setup();

  await subscriber.connect();

  expect(connection.isReady).toBe(true);
  expect(client.isOpen).toBe(false);
});

test('CA-16 CA-47 the connection keeps every limit of its socket, also of silence, without the command deadline', () => {
  const { duplicate } = setup();

  expect(duplicate.mock.calls).toStrictEqual([[{ commandOptions: {} }]]);
});

test('CA-11 CA-24 a subscription resolves only once the server has confirmed it', async () => {
  const { connection, subscriber } = await setupConnected();
  let confirm: () => void = () => undefined;
  connection.confirmation = new Promise((resolve) => (confirm = resolve));
  const resolved: string[] = [];

  const both = Promise.all([
    subscriber
      .subscribe('a', () => undefined)
      .then(() => resolved.push('channel')),
    subscriber
      .subscribePattern('a:*', () => undefined)
      .then(() => resolved.push('pattern')),
  ]);
  await new Promise((resolve) => setImmediate(resolve));
  const beforeConfirmation = [...resolved];
  confirm();
  await both;

  expect(beforeConfirmation).toStrictEqual([]);
  expect(resolved).toStrictEqual(['channel', 'pattern']);
});

test('CA-30 a listener receives each message as published', async () => {
  const { connection, subscriber } = await setupConnected();
  const seen: unknown[] = [];
  await subscriber.subscribe('a', (message) => seen.push(message));

  connection.publish('a', 'é one');
  connection.publish('a', 'two');

  expect(seen).toStrictEqual(['é one', 'two']);
});

test('CA-12 CA-24 a subscription while not connected rejects and registers nothing', async () => {
  const { connection, subscriber } = setup();
  const seen: unknown[] = [];

  const channel = subscriber.subscribe('a', (message) => seen.push(message));
  const pattern = subscriber.subscribePattern('a:*', (message) =>
    seen.push(message),
  );

  await expect(channel).rejects.toThrow('Redis subscriber is not connected');
  await expect(pattern).rejects.toThrow('Redis subscriber is not connected');
  connection.reconnect();
  connection.reconnect();
  expect(seen).toStrictEqual([]);
});

test('CA-24 CA-31 a subscription the server refuses rejects with its error and registers nothing', async () => {
  const { connection, subscriber } = await setupConnected();
  const refusal = new Error('NOPERM');
  connection.refusal = refusal;
  const seen: unknown[] = [];

  const channel = subscriber.subscribe('a', (message) => seen.push(message));
  const pattern = subscriber.subscribePattern('a:*', (message) =>
    seen.push(message),
  );

  await expect(channel).rejects.toBe(refusal);
  await expect(pattern).rejects.toBe(refusal);
  connection.reconnect();
  expect(seen).toStrictEqual([]);
});

test('CA-13 each restored connection calls every listener once with undefined, and the first calls none', async () => {
  const { connection, subscriber } = await setupConnected();
  const first: unknown[] = [];
  const second: unknown[] = [];
  await subscriber.subscribe('a', (message) => first.push(message));
  await subscriber.subscribe('b', (message) => second.push(message));
  const beforeTheLoss = [...first, ...second];

  connection.reconnect();
  connection.reconnect();

  expect(beforeTheLoss).toStrictEqual([]);
  expect(first).toStrictEqual([undefined, undefined]);
  expect(second).toStrictEqual([undefined, undefined]);
});

test('CA-14 releasing a subscription ends that one only, also when its listener has another', async () => {
  const { connection, subscriber } = await setupConnected();
  const seen: unknown[] = [];
  const listener = (message: string | undefined) => seen.push(message);
  const release = await subscriber.subscribe('a', listener);
  await subscriber.subscribe('b', listener);

  await release();

  connection.publish('a', 'released');
  connection.publish('b', 'kept');
  connection.reconnect();
  expect(seen).toStrictEqual(['kept', undefined]);
});

test('CA-15 a listener that throws does not keep a message or a restored connection from the others', async () => {
  const { connection, subscriber } = await setupConnected();
  const seen: unknown[] = [];
  await subscriber.subscribe('a', () => {
    throw new Error('listener failure');
  });
  await subscriber.subscribe('a', (message) => seen.push(message));

  connection.publish('a', 'one');
  connection.reconnect();

  expect(seen).toStrictEqual(['one', undefined]);
});

test('CA-18 after close the connection is closed and no listener is called', async () => {
  const { connection, subscriber } = await setupConnected();
  const seen: unknown[] = [];
  await subscriber.subscribe('a', (message) => seen.push(message));

  subscriber.close();

  connection.reconnect();
  expect(seen).toStrictEqual([]);
  expect(connection.isDestroyed).toBe(true);
});

test('CA-9 CA-60 an error while ready reports nothing; a lost connection is reported once, and its return', async () => {
  const report = vi.fn((_word: RedisReport): undefined => undefined);
  const { connection } = await setupConnected({ report });

  connection.emit('error', new Error('one reply failed'));
  connection.isReady = false;
  connection.emit('error', new Error('SECRET'));
  connection.emit('error', new Error('again'));
  connection.reconnect();
  connection.destroy();
  connection.emit('error', new Error('rejected by destroy'));

  expect(report.mock.calls).toStrictEqual([['lost'], ['restored']]);
});

test('CA-33 a pattern listener receives the channel too, and neither after a restored connection', async () => {
  const { connection, subscriber } = await setupConnected();
  const seen: unknown[] = [];
  await subscriber.subscribePattern('a:*', (message, channel) =>
    seen.push({ message, channel }),
  );

  connection.publishMatched('a:*', 'a:b', '1');
  connection.reconnect();

  expect(seen).toStrictEqual([
    { message: '1', channel: 'a:b' },
    { message: undefined, channel: undefined },
  ]);
});

test('CA-14 CA-24 releasing a pattern subscription leaves the others of the pattern', async () => {
  const { connection, subscriber } = await setupConnected();
  const released: unknown[] = [];
  const kept: unknown[] = [];
  const release = await subscriber.subscribePattern('a:*', (message) =>
    released.push(message),
  );
  await subscriber.subscribePattern('a:*', (message) => kept.push(message));

  await release();

  connection.publishMatched('a:*', 'a:c', '2');
  connection.reconnect();
  expect(released).toStrictEqual([]);
  expect(kept).toStrictEqual(['2', undefined]);
});

test.each([
  { release: 'fails', answer: () => Promise.reject(new Error('offline')) },
  {
    release: 'gets no answer',
    answer: () => new Promise<void>(() => undefined),
  },
])(
  'CA-14 a listener whose release $release is not called again',
  async ({ answer }) => {
    const { connection, subscriber } = await setupConnected();
    const seen: unknown[] = [];
    const release = await subscriber.subscribe('a', (message) =>
      seen.push(message),
    );
    vi.spyOn(connection, 'unsubscribe').mockImplementation(answer);

    release().catch(() => undefined);

    connection.publish('a', 'late');
    connection.reconnect();
    expect(seen).toStrictEqual([]);
  },
);
