// The drain of real connections: what a listening server does with the sockets it holds.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { once } from 'node:events';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect as tlsConnect } from 'node:tls';
import { afterAll, onTestFinished, test } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import { createApp, type CreateAppOptions } from '../../src/app.js';
import { apiHost } from '../fixtures/api-host.js';
import {
  authnOver,
  COOKIE,
  database,
  ORIGIN,
  SIGNED_IN,
  type Lookup,
} from '../fixtures/api-app.js';
import { tlsPair } from '../fixtures/tls-pair.js';

/** A promise that something else settles. */
function gate() {
  let open: () => void = () => undefined;
  const opened = new Promise<void>((resolve) => (open = resolve));
  return {
    opened,
    open: () => {
      open();
    },
  };
}

/** The app on a free port, with its server. */
async function listening(lookup: Lookup, options: CreateAppOptions = {}) {
  const over = database();
  const app: INestApplication<Server> = await createApp(
    over,
    authnOver(over.db, lookup),
    ORIGIN,
    options,
  );
  await app.listen(0, '127.0.0.1');
  const server = app.getHttpServer();
  const address = server.address();
  assert.ok(typeof address === 'object' && address !== null);
  return { app, server, port: address.port };
}

// A raw HTTP/1.1 connection, so the test decides what each connection carries and when. Like a
// client that keeps its side open, it never closes the connection itself.
async function rawConnection(port: number, tls: boolean) {
  const socket = tls
    ? tlsConnect({ port, host: '127.0.0.1', rejectUnauthorized: false })
    : connect({ port, host: '127.0.0.1', allowHalfOpen: true });
  await once(socket, tls ? 'secureConnect' : 'connect');
  let received = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk: string) => (received += chunk));
  // The server closed its side: a client that keeps its own side open sees only 'end'.
  const closed = new Promise((resolve) => {
    socket.once('end', resolve);
    socket.once('close', resolve);
  });
  return {
    send: (path: string) =>
      socket.write(
        `GET ${path} HTTP/1.1\r\nhost: 127.0.0.1\r\ncookie: ${COOKIE}\r\nconnection: keep-alive\r\n\r\n`,
      ),
    received: () => received,
    closed,
    destroy: () => socket.destroy(),
  };
}

async function eventually(condition: () => boolean) {
  while (!condition()) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const tlsDir = mkdtempSync(join(tmpdir(), 'api-drain-tls-'));
afterAll(() => {
  rmSync(tlsDir, { recursive: true, force: true });
});

for (const tls of [false, true]) {
  test(`API-65 API-58 a kept-alive, an unused and a busy connection do not hold the drain past its deadline${tls ? ', over TLS' : ''}`, async () => {
    let lookups = 0;
    const second = gate();
    const answer = gate();
    const pair = tls && tlsPair(tlsDir, 'drain');
    const { app, server, port } = await listening(
      async () => {
        lookups += 1;
        if (lookups === 2) {
          second.open();
          await answer.opened;
        }
        return SIGNED_IN;
      },
      pair
        ? {
            httpsOptions: {
              key: readFileSync(pair.key),
              cert: readFileSync(pair.cert),
            },
          }
        : {},
    );
    const idle = await rawConnection(port, tls);
    idle.send('/api/me');
    await eventually(() => /\r\n\r\n[\s\S]*\}/u.test(idle.received()));
    const busy = await rawConnection(port, tls);
    busy.send('/api/me');
    await second.opened;
    const unused = await rawConnection(port, tls);
    try {
      const draining = apiHost().shutDownGracefully(app, 2_000);
      await eventually(() => !server.listening);
      answer.open();
      assert.equal(await draining, 'drained');
      // The admitted request still completes, and its client is told not to reuse the connection.
      await busy.closed;
      assert.match(busy.received(), /^HTTP\/1\.1 200 /u);
      assert.match(busy.received(), /\r\nconnection: close\r\n/iu);
      await Promise.all([idle.closed, unused.closed]);
    } finally {
      // Only a failed run gets here with connections still open.
      for (const connection of [idle, busy, unused]) {
        connection.destroy();
      }
      server.closeAllConnections();
    }
  });
}

test('API-58 requests pipelined on one connection before the drain are all answered, and one sent during it does no harm', async () => {
  let lookups = 0;
  const answer = gate();
  const { app, server, port } = await listening(async () => {
    lookups += 1;
    await answer.opened;
    return SIGNED_IN;
  });
  const connection = await rawConnection(port, false);
  onTestFinished(() => {
    connection.destroy();
    server.closeAllConnections();
  });
  connection.send('/api/me');
  connection.send('/api/me');
  await eventually(() => lookups === 2);
  const draining = apiHost().shutDownGracefully(app, 2_000);
  await eventually(() => !server.listening);
  // Answered synchronously by the router, before any later request listener runs.
  const late = once(server, 'request');
  connection.send('/api/nope');
  await late;
  answer.open();
  assert.equal(await draining, 'drained');
  await connection.closed;
  assert.equal(connection.received().match(/HTTP\/1\.1 200 /gu)?.length, 2);
});
