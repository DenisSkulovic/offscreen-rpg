import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { createRedisClient } from '../../src/command.module.js';
import { createSubscriber } from '../../src/subscriber.module.js';
import type { RedisSubscriber } from '../../src/subscriber.types.js';
import {
  startStubRedis,
  until,
  type StubRedis,
} from '../fixtures/stub-redis.js';

let stub: StubRedis;
const subscribers: RedisSubscriber[] = [];

before(async () => {
  stub = await startStubRedis();
});

after(async () => {
  for (const subscriber of subscribers) {
    subscriber.close();
  }
  await stub.close();
});

function subscriber(report: () => undefined = () => undefined) {
  const created = createSubscriber(
    createRedisClient(stub.url, () => undefined),
    report,
  );
  subscribers.push(created);
  return created;
}

async function connected(report?: () => undefined) {
  const created = subscriber(report);
  await created.connect();
  return created;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    sleep(ms).then(() => Promise.reject(new Error('stalled'))),
  ]);
}

/** Drops every connection and waits until `channel` is subscribed again. */
async function reconnect(channel: string): Promise<void> {
  const accepted = stub.accepted();
  stub.dropConnections();
  await until(
    () => stub.accepted() > accepted && stub.publish(channel, 'probe') > 0,
  );
}

test('CA-10 the subscriber has its own connection under the client user, opened by connect', async () => {
  const client = createRedisClient(stub.url, () => undefined);
  const created = createSubscriber(client, () => undefined);
  subscribers.push(created);
  const before = stub.accepted();
  await sleep(50);
  assert.equal(stub.accepted(), before);
  await created.connect();
  assert.equal(stub.accepted(), before + 1);
  const opened = stub.commands.filter((c) => c.connection === before + 1);
  assert.deepEqual(opened[0]?.args, ['AUTH', 'cache', 'pw']);
  assert.equal(client.isOpen, false);
});

test('CA-11 subscribe resolves after the server confirms, then delivers each message as published', async () => {
  const created = await connected();
  const seen: (string | null)[] = [];
  stub.delay.set('SUBSCRIBE', 50);
  try {
    const started = Date.now();
    await created.subscribe('ca11', (message) => seen.push(message));
    assert.ok(Date.now() - started >= 40);
  } finally {
    stub.delay.delete('SUBSCRIBE');
  }
  stub.publish('ca11', 'é one');
  stub.publish('ca11', 'two');
  await until(() => seen.length === 2);
  assert.deepEqual(seen, ['é one', 'two']);
});

test('CA-12 subscribe while not connected rejects at once and registers nothing', async () => {
  const created = subscriber();
  const seen: (string | null)[] = [];
  await assert.rejects(
    within(
      created.subscribe('ca12-early', (message) => seen.push(message)),
      200,
    ),
    (error) => !(error instanceof Error) || error.message !== 'stalled',
  );
  await created.connect();
  await sleep(50);
  assert.equal(stub.publish('ca12-early', 'x'), 0);
  assert.deepEqual(seen, []);
});

test('CA-12 a refused subscribe rejects with the server error and registers nothing', async () => {
  const created = await connected();
  const refused: (string | null)[] = [];
  stub.refuse.set('SUBSCRIBE', 'NOPERM no permissions to access a channel');
  try {
    await assert.rejects(
      created.subscribe('ca12-refused', (message) => refused.push(message)),
      /NOPERM/,
    );
  } finally {
    stub.refuse.delete('SUBSCRIBE');
  }
  await created.subscribe('ca12-other', () => undefined);
  await reconnect('ca12-other');
  await sleep(50);
  assert.deepEqual(refused, []);
});

test('CA-13 after a reconnect the subscriptions return first, then each listener gets null once', async () => {
  const created = await connected();
  const first: (string | null)[] = [];
  const second: (string | null)[] = [];
  const other: (string | null)[] = [];
  const subscribedAtNotice: number[] = [];
  await created.subscribe('ca13-a', (message) => {
    first.push(message);
    if (message === null) {
      subscribedAtNotice.push(
        stub.publish('ca13-a', 'resubscribed') +
          stub.publish('ca13-b', 'resubscribed'),
      );
    }
  });
  await created.subscribe('ca13-a', (message) => second.push(message));
  await created.subscribe('ca13-b', (message) => other.push(message));
  await sleep(50);
  assert.deepEqual(
    [first, second, other],
    [[], [], []],
    'no notice at the first connection',
  );

  stub.dropConnections();
  await until(
    () => first.includes(null) && second.includes(null) && other.includes(null),
  );
  assert.deepEqual(subscribedAtNotice, [2]);
  await sleep(50);
  for (const seen of [first, second, other]) {
    assert.equal(seen.filter((message) => message === null).length, 1);
  }
});

test('CA-14 a released listener receives nothing more; the others keep receiving', async () => {
  const created = await connected();
  const released: (string | null)[] = [];
  const kept: (string | null)[] = [];
  const release = await created.subscribe('ca14', (message) =>
    released.push(message),
  );
  await created.subscribe('ca14', (message) => kept.push(message));
  await release();
  stub.publish('ca14', 'after release');
  await until(() => kept.includes('after release'));
  await reconnect('ca14');
  await until(() => kept.includes(null));
  assert.deepEqual(released, []);
});

test('CA-15 a throwing listener does not stop the other listeners or the connection', async () => {
  const created = await connected();
  const kept: (string | null)[] = [];
  await created.subscribe('ca15', () => {
    throw new Error('listener failure');
  });
  await created.subscribe('ca15', (message) => kept.push(message));
  stub.publish('ca15', 'one');
  await within(
    until(() => kept.includes('one'), 500),
    1000,
  );
  stub.dropConnections();
  await within(
    until(() => kept.includes(null), 2000),
    3000,
  );
  stub.publish('ca15', 'two');
  await within(
    until(() => kept.includes('two'), 500),
    1000,
  );
});

test('CA-16 a subscription confirmed after the command deadline succeeds, and a quiet channel still delivers', async () => {
  const created = await connected();
  const seen: (string | null)[] = [];
  stub.delay.set('SUBSCRIBE', 300);
  try {
    await within(
      created.subscribe('ca16', (message) => seen.push(message)),
      2000,
    );
  } finally {
    stub.delay.delete('SUBSCRIBE');
  }
  await sleep(300);
  stub.publish('ca16', 'late');
  await until(() => seen.includes('late'));
});

test('CA-18 after close no listener is called and the connection is closed', async () => {
  const created = subscriber();
  await created.connect();
  const seen: (string | null)[] = [];
  await created.subscribe('ca18', (message) => seen.push(message));
  created.close();
  await until(() => stub.publish('ca18', 'after close') === 0);
  await sleep(50);
  assert.deepEqual(seen, []);
});

test('CA-9 a subscriber error event calls the reporter with no arguments, and a throwing reporter is discarded', async () => {
  const calls: unknown[][] = [];
  const created = await connected((...args: unknown[]) => {
    calls.push(args);
    throw new Error('reporter failure');
  });
  const seen: (string | null)[] = [];
  await created.subscribe('ca9', (message) => seen.push(message));
  stub.dropConnections();
  await until(() => calls.length > 0 && seen.includes(null));
  assert.ok(calls.every((args) => args.length === 0));
  stub.publish('ca9', 'still running');
  await until(() => seen.includes('still running'));
});

test('CA-24 subscribePattern delivers matching channels with their name, restores with null, and releases alone', async () => {
  const created = await connected();
  const seen: [string | null, string | null][] = [];
  const other: (string | null)[] = [];
  const release = await created.subscribePattern('ca24:*:hint', (m, c) =>
    seen.push([m, c]),
  );
  await created.subscribePattern('ca24:*:hint', (m) => other.push(m));
  stub.publish('ca24:a:hint', '1');
  stub.publish('ca24:b:other', 'no');
  stub.publish('ca24:b:hint', '2');
  await until(() => seen.length === 2);
  assert.deepEqual(seen, [
    ['1', 'ca24:a:hint'],
    ['2', 'ca24:b:hint'],
  ]);
  await release();
  stub.publish('ca24:c:hint', '3');
  await until(() => other.includes('3'));
  assert.equal(seen.length, 2);
  stub.dropConnections();
  await until(() => other.includes(null));
});

test('CA-24 subscribePattern while not connected rejects at once', async () => {
  const created = subscriber();
  await assert.rejects(
    within(
      created.subscribePattern('ca24x:*', () => undefined),
      200,
    ),
    (error) => error instanceof Error && error.message !== 'stalled',
  );
});
