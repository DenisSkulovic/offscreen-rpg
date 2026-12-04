import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createRedisClient } from '../../src/client.js';

const url = 'redis://cache:pw@127.0.0.1:6379';

test('construction returns a disconnected client and opens no connection', () => {
  const client = createRedisClient(url, () => undefined);
  assert.equal(client.isOpen, false);
  assert.equal(client.isReady, false);
});

test('SDK error events call the reporter with no arguments', () => {
  const calls: unknown[][] = [];
  const client = createRedisClient(url, (...args: unknown[]) => {
    calls.push(args);
    return undefined;
  });
  assert.equal(
    client.emit('error', new Error('SDK-SECRET redis://u:p@h')),
    true,
  );
  assert.deepEqual(calls, [[]]);
});

test('a throwing reporter never escapes into the SDK event emitter', () => {
  const client = createRedisClient(url, () => {
    throw new Error('reporter failure');
  });
  assert.doesNotThrow(() => client.emit('error', new Error('x')));
});

test('an error listener is attached before the client is returned', () => {
  const client = createRedisClient(url, () => undefined);
  assert.ok(client.listenerCount('error') >= 1);
});

test('asynchronous reporters are rejected by the type system', () => {
  const never = false as boolean;
  if (never) {
    // @ts-expect-error async reporters violate the synchronous reporter contract
    createRedisClient(url, async () => undefined);
  }
});
