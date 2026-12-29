// Specification test of the port for a test (CFG-52), over the real network stack.
import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createServer } from 'node:net';

import { test } from 'vitest';

import { freePort } from '../../vitest/free-port.ts';

/** Listens on `port`, or on any the system chooses, and says which. */
async function listenOnce(port = 0): Promise<number> {
  const server = createServer().listen(port, '127.0.0.1');
  await once(server, 'listening');
  const address = server.address();
  assert.ok(typeof address === 'object' && address !== null);
  server.close();
  await once(server, 'close');
  return address.port;
}

test('CFG-52 a free port goes to nobody who asks for any port, and whoever names it can listen there', async () => {
  const held = new Set<number>();
  for (let count = 0; count < 200; count += 1) {
    held.add(await freePort());
  }

  // The system chooses among some 28,000 ports: were the 200 free to it, about 40 would come up.
  const taken: number[] = [];
  for (let count = 0; count < 6000; count += 1) {
    const port = await listenOnce();
    if (held.has(port)) {
      taken.push(port);
    }
  }

  assert.deepEqual(taken, []);
  for (const port of held) {
    assert.equal(await listenOnce(port), port);
  }
});
