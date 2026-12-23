// The subscriber's own logic over a stubbed SDK connection: who is told what, and when. The same
// statements over a socket and over a real Redis are in test/integration.
import assert from 'node:assert/strict';
import { EventEmitter } from 'node:events';
import { test } from 'node:test';
import { createRedisClient } from './command.module.js';
import { SubscriberClient } from './subscriber.client.js';
import { createSubscriber } from './subscriber.module.js';

type Deliver = (message: string, channel: string) => void;

/** The SDK's Pub/Sub connection as the subscriber uses it. */
class StubConnection extends EventEmitter {
  isReady = false;
  destroyed = false;
  refusal: Error | undefined;
  readonly channels = new Map<string, Set<Deliver>>();
  readonly patterns = new Map<string, Set<Deliver>>();
  /** While set, the server has not yet confirmed a subscription. */
  confirmation: Promise<void> | undefined;

  connect() {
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
    this.destroyed = true;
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

function setUp(report: () => undefined = () => undefined) {
  const client = createRedisClient('redis://cache:pw@redis.test', report);
  const connection = new StubConnection();
  const duplicated: unknown[] = [];
  Object.defineProperty(client, 'duplicate', {
    value: (options: unknown) => {
      duplicated.push(options);
      return connection;
    },
  });
  return {
    connection,
    duplicated,
    client,
    subscriber: createSubscriber(client, report),
  };
}

async function connected(report?: () => undefined) {
  const made = setUp(report);
  await made.subscriber.connect();
  return made;
}

type Seen = (string | null)[];

test('CA-10 CA-16 the subscriber has its own connection, without the command and idle deadlines', () => {
  const { connection, duplicated, client, subscriber } = setUp();
  assert.ok(subscriber instanceof SubscriberClient);
  assert.equal(connection.isReady, false);
  assert.equal(duplicated.length, 1);
  const [options] = duplicated;
  assert.ok(typeof options === 'object' && options !== null);
  assert.ok('commandOptions' in options && 'socket' in options);
  assert.deepEqual(options.commandOptions, {});
  assert.ok(typeof options.socket === 'object' && options.socket !== null);
  assert.equal('socketTimeout' in options.socket, false);
  assert.ok('reconnectStrategy' in options.socket);
  assert.ok('connectTimeout' in options.socket);
  assert.equal(client.isOpen, false);
});

test('CA-10 connect opens the own connection and none of the client it was made from', async () => {
  const { connection, subscriber, client } = setUp();
  await subscriber.connect();
  assert.equal(connection.isReady, true);
  assert.equal(client.isOpen, false);
});

test('CA-11 CA-24 a subscription resolves only once the server has confirmed it', async () => {
  const { connection, subscriber } = await connected();
  let confirm: () => void = () => undefined;
  connection.confirmation = new Promise((resolve) => (confirm = resolve));
  let resolved = 0;
  const count = () => (resolved += 1);
  const channel = subscriber.subscribe('a', () => undefined).then(count);
  const pattern = subscriber
    .subscribePattern('a:*', () => undefined)
    .then(count);
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal(resolved, 0);
  confirm();
  await Promise.all([channel, pattern]);
  assert.equal(resolved, 2);
});

test('CA-11 each message is delivered as published', async () => {
  const { connection, subscriber } = await connected();
  const seen: Seen = [];
  await subscriber.subscribe('a', (message) => seen.push(message));
  connection.publish('a', 'é one');
  connection.publish('a', 'two');
  assert.deepEqual(seen, ['é one', 'two']);
});

test('CA-12 subscribing while not connected, or refused, rejects and registers nothing', async () => {
  const { connection, subscriber } = setUp();
  const seen: Seen = [];
  await assert.rejects(
    subscriber.subscribe('a', (message) => seen.push(message)),
    /not connected/,
  );
  await subscriber.connect();
  connection.refusal = new Error('NOPERM');
  await assert.rejects(
    subscriber.subscribe('a', (message) => seen.push(message)),
    /NOPERM/,
  );
  connection.reconnect();
  assert.deepEqual(seen, []);
});

test('CA-13 after a reconnect each listener gets null once, and none at the first connection', async () => {
  const { connection, subscriber } = await connected();
  const first: Seen = [];
  const second: Seen = [];
  await subscriber.subscribe('a', (message) => first.push(message));
  await subscriber.subscribe('b', (message) => second.push(message));
  assert.deepEqual([first, second], [[], []]);
  connection.reconnect();
  assert.deepEqual([first, second], [[null], [null]]);
  connection.reconnect();
  assert.deepEqual(
    [first, second],
    [
      [null, null],
      [null, null],
    ],
  );
});

test('CA-14 a released listener receives nothing more; the same listener subscribed again still does', async () => {
  const { connection, subscriber } = await connected();
  const seen: Seen = [];
  const listener = (message: string | null) => seen.push(message);
  const release = await subscriber.subscribe('a', listener);
  await subscriber.subscribe('b', listener);
  await release();
  connection.publish('a', 'released');
  connection.publish('b', 'kept');
  connection.reconnect();
  assert.deepEqual(seen, ['kept', null]);
});

test('CA-15 a throwing listener does not stop the other listeners', async () => {
  const { connection, subscriber } = await connected();
  const seen: Seen = [];
  await subscriber.subscribe('a', () => {
    throw new Error('listener failure');
  });
  await subscriber.subscribe('a', (message) => seen.push(message));
  connection.publish('a', 'one');
  connection.reconnect();
  assert.deepEqual(seen, ['one', null]);
});

test('CA-18 after close no listener is called and the connection is closed', async () => {
  const { connection, subscriber } = await connected();
  const seen: Seen = [];
  await subscriber.subscribe('a', (message) => seen.push(message));
  subscriber.close();
  connection.reconnect();
  assert.deepEqual(seen, []);
  assert.ok(connection.destroyed);
});

test('CA-9 a subscriber error event calls the reporter with no arguments, and a throwing reporter is discarded', async () => {
  const calls: unknown[][] = [];
  const { connection } = await connected((...args: unknown[]) => {
    calls.push(args);
    throw new Error('reporter failure');
  });
  assert.doesNotThrow(() => connection.emit('error', new Error('SECRET')));
  assert.deepEqual(calls, [[]]);
  connection.emit('error', new Error('again'));
  assert.deepEqual(calls, [[], []]);
});

test('CA-24 a pattern listener gets the channel name too, null after a reconnect, and is released alone', async () => {
  const { connection, subscriber } = await connected();
  const seen: [string | null, string | null][] = [];
  const other: Seen = [];
  const release = await subscriber.subscribePattern('a:*', (message, channel) =>
    seen.push([message, channel]),
  );
  await subscriber.subscribePattern('a:*', (message) => other.push(message));
  connection.publishMatched('a:*', 'a:b', '1');
  connection.reconnect();
  await release();
  connection.publishMatched('a:*', 'a:c', '2');
  assert.deepEqual(seen, [
    ['1', 'a:b'],
    [null, null],
  ]);
  assert.deepEqual(other, ['1', null, '2']);
});
