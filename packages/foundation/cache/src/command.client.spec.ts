// What this package decides about the client, without a connection: its options and its error
// handling. What the SDK then does on a connection is in test/integration.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CommandClient } from './command.client.js';
import { must } from '../test/fixtures/must.js';

const URL = 'redis://cache:pw@redis.test:6379';
const create = (report: () => undefined = () => undefined) =>
  new CommandClient(URL, report).createDisconnected();

test('CA-5 creating a client opens no connection', () => {
  const client = create();
  assert.equal(must(client.options).url, URL);
  assert.equal(client.isOpen, false);
  assert.equal(client.isReady, false);
});

test('CA-6 CA-7 CA-20 a command has a deadline also once sent, and nothing queues offline or without bound', () => {
  const options = must(create().options);
  assert.equal(options.disableOfflineQueue, true);
  assert.deepEqual(options.commandOptions, {
    timeout: 100,
    rejectInFlight: true,
  });
  assert.equal(options.commandsQueueMaxLength, 256);
});

test('CA-22 the reconnection delay grows with each attempt, with jitter, to a cap', () => {
  const strategy = create().options.socket?.reconnectStrategy;
  assert.ok(typeof strategy === 'function');
  const delay = (retries: number) =>
    Number(strategy(retries, new Error('dropped')));
  for (const [retries, base] of [
    [0, 50],
    [1, 100],
    [5, 1600],
    [6, 2000],
    [1000, 2000],
  ] as const) {
    const waited = delay(retries);
    assert.ok(
      waited >= base && waited < base + 200,
      `retry ${String(retries)}`,
    );
  }
});

test('CA-9 an error event calls the reporter with no arguments, and a throwing reporter is discarded', () => {
  const calls: unknown[][] = [];
  const client = create((...args: unknown[]) => {
    calls.push(args);
    throw new Error('reporter failure');
  });
  assert.doesNotThrow(() =>
    client.emit('error', new Error('SDK-SECRET redis://u:p@h')),
  );
  assert.deepEqual(calls, [[]]);
  client.emit('error', new Error('again'));
  assert.deepEqual(calls, [[], []]);
});
