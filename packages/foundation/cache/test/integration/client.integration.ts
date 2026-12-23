import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { RedisClient } from '../../src/command.client.js';
import { createRedisClient } from '../../src/command.module.js';
import {
  startStubRedis,
  until,
  type StubRedis,
} from '../fixtures/stub-redis.js';

let stub: StubRedis;
const clients: RedisClient[] = [];

before(async () => {
  stub = await startStubRedis();
});

after(async () => {
  for (const client of clients) {
    if (client.isOpen) {
      client.destroy();
    }
  }
  await stub.close();
});

function client(report: () => undefined = () => undefined): RedisClient {
  const created = createRedisClient(stub.url, report);
  clients.push(created);
  return created;
}

async function connected(report?: () => undefined): Promise<RedisClient> {
  const created = client(report);
  await created.connect();
  return created;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

/** Rejects with `stalled` when `promise` has not settled within `ms`. */
function within<T>(promise: Promise<T>, ms: number): Promise<T> {
  return Promise.race([
    promise,
    sleep(ms).then(() => Promise.reject(new Error('stalled'))),
  ]);
}

const notStalled = (error: unknown) =>
  !(error instanceof Error) || error.message !== 'stalled';

const sent = (key: string) =>
  stub.commands.filter((c) => c.args[0] === 'GET' && c.args[1] === key).length;

test('CA-5 creating a client opens no connection', async () => {
  const before = stub.accepted();
  const created = client();
  await sleep(50);
  assert.equal(stub.accepted(), before);
  assert.equal(created.isOpen, false);
});

test('CA-6 a command while not connected is rejected at once and never sent', async () => {
  const fresh = client();
  await assert.rejects(within(fresh.get('ca6-before'), 50), notStalled);

  const open = await connected();
  stub.refuse.set('AUTH', 'WRONGPASS stub is refusing');
  stub.dropConnections();
  await until(() => !open.isReady);
  try {
    await assert.rejects(within(open.get('ca6-reconnecting'), 50), notStalled);
  } finally {
    stub.refuse.delete('AUTH');
  }
  await until(() => open.isReady);
  await open.ping();

  open.destroy();
  await assert.rejects(within(open.get('ca6-destroyed'), 50), notStalled);
  assert.equal(
    sent('ca6-before') + sent('ca6-reconnecting') + sent('ca6-destroyed'),
    0,
  );
});

test('CA-7 a command without a reply within the deadline rejects, and its late reply reaches no one', async () => {
  const open = await connected();
  await open.set('ca7', 'own');
  stub.freeze();
  try {
    await assert.rejects(within(open.get('ca7-late'), 1000), notStalled);
    assert.equal(sent('ca7-late'), 1, 'the command was sent');
  } finally {
    stub.thaw();
  }
  assert.equal(await within(open.get('ca7'), 1000), 'own');
  assert.equal(await within(open.ping(), 1000), 'PONG');
});

test('CA-8 a dropped connection rejects its waiting commands, sends none again and reconnects', async () => {
  const open = await connected();
  const accepted = stub.accepted();
  stub.freeze();
  const waiting = open.get('ca8');
  await until(() => sent('ca8') === 1);
  stub.dropConnections();
  stub.thaw();
  await assert.rejects(within(waiting, 1000), notStalled);
  await until(() => open.isReady && stub.accepted() > accepted);
  assert.equal(await open.ping(), 'PONG');
  await sleep(50);
  assert.equal(sent('ca8'), 1);
});

test('CA-9 an error event calls the reporter with no arguments', async () => {
  const calls: unknown[][] = [];
  const open = await connected((...args: unknown[]) => {
    calls.push(args);
    return undefined;
  });
  stub.dropConnections();
  await until(() => calls.length > 0);
  open.emit('error', new Error('SDK-SECRET redis://u:p@h'));
  assert.ok(calls.length > 1);
  assert.ok(calls.every((args) => args.length === 0));
});

test('CA-9 a throwing reporter is discarded and the client keeps running', async () => {
  let reports = 0;
  const open = await connected(() => {
    reports += 1;
    throw new Error('reporter failure');
  });
  assert.doesNotThrow(() => open.emit('error', new Error('x')));
  stub.dropConnections();
  await until(() => reports > 1 && open.isReady);
  assert.equal(await open.ping(), 'PONG');
});

test('CA-9 the reporter is synchronous: an async function does not type-check', () => {
  const never = false as boolean;
  if (never) {
    // @ts-expect-error async reporters violate the synchronous reporter contract
    createRedisClient(stub.url, () => Promise.resolve(undefined));
  }
});

test('CA-20 a full queue rejects a further command at once', async () => {
  const open = await connected();
  stub.freeze();
  const pending: Promise<unknown>[] = [];
  let refused: Error | undefined;
  try {
    for (let i = 0; i < 10_000 && refused === undefined; i += 1) {
      const command = open.get(`ca20-${String(i)}`);
      pending.push(command.catch(() => undefined));
      // A refusal is already settled; a queued command is not.
      refused = await Promise.race([
        command.then(
          () => undefined,
          (error: unknown) => (error instanceof Error ? error : undefined),
        ),
        new Promise<undefined>((resolve) =>
          setImmediate(() => {
            resolve(undefined);
          }),
        ),
      ]);
    }
  } finally {
    stub.thaw();
  }
  assert.ok(refused, 'the queue has a limit');
  assert.match(refused.message, /queue is full/);
  await Promise.all(pending);
});
