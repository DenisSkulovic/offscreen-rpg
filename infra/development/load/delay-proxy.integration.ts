import assert from 'node:assert/strict';
import { once } from 'node:events';
import { connect, createServer } from 'node:net';
import { afterEach, beforeEach, expect, test } from 'vitest';

import { startDelayProxy } from './delay-proxy.ts';
import type { DelayProxy } from './delay-proxy.ts';

const DELAY_MS = 100;

const echo = createServer((socket) => socket.pipe(socket));
let proxy: DelayProxy;

beforeEach(async () => {
  echo.listen(0, '127.0.0.1');
  await once(echo, 'listening');
  const address = echo.address();
  assert.ok(address !== null && typeof address === 'object');
  proxy = await startDelayProxy(address.port, DELAY_MS);
});

afterEach(async () => {
  await proxy.close();
  echo.close();
});

/** Sends each message, and answers what came back with the time it took. */
async function exchange(
  messages: readonly string[],
): Promise<{ answer: string; ms: number }> {
  const socket = connect(proxy.port, '127.0.0.1');
  await once(socket, 'connect');
  const start = performance.now();
  let answer = '';
  socket.on('data', (data) => (answer += data.toString()));
  for (const message of messages) {
    socket.write(message);
  }
  socket.end();
  await once(socket, 'close');
  return { answer, ms: performance.now() - start };
}

test('DEV-77 delays what the program sends', async () => {
  const { ms } = await exchange(['one']);

  // Node may fire a timer a millisecond early.
  expect(ms).toBeGreaterThanOrEqual(DELAY_MS - 2);
});

test('DEV-77 delivers every message in the order sent', async () => {
  const messages = Array.from({ length: 50 }, (_, n) => `${String(n)};`);

  const { answer } = await exchange(messages);

  expect(answer).toBe(messages.join(''));
});

test('DEV-98 a proxy that is cut drops its connections and takes none until it is restored', async () => {
  const held = connect(proxy.port, '127.0.0.1');
  await once(held, 'connect');
  held.on('error', () => undefined);
  const dropped = once(held, 'close');

  proxy.cut();

  await dropped;
  await expect(exchange(['away'])).rejects.toThrow();
  proxy.restore();
  await expect(exchange(['back'])).resolves.toMatchObject({ answer: 'back' });
});
