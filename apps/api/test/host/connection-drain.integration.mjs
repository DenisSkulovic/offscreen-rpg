// The drain of real connections: what a listening server does with the sockets it holds.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { after, test } from 'node:test';
import { connect as tlsConnect } from 'node:tls';
import { createAuthnServices } from '@offscreen/authn';
import { createApp } from '../../dist/src/app.js';
import { shutDownGracefully } from '../../dist/src/bootstrap/process-lifecycle.js';
import { tlsPair } from '../fixtures/tls-pair.mjs';

const ORIGIN = 'http://localhost:3000';
const COOKIE = 'x.session_token=1';
const USER = { id: 'user-1', name: 'Ada', email: 'ada@example.com' };

function testAuth() {
  const database = {
    close: async () => {
      void 0;
    },
    db: {},
  };
  const { auth, sessions } = createAuthnServices(database.db, {
    origin: ORIGIN,
    secret: 'http-contract-only-placeholder-secret-12',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  auth.api.getSession = async ({ headers }) =>
    headers.get('cookie')?.includes(COOKIE)
      ? { user: USER, session: { id: 's-1' } }
      : null;
  return { database, auth, sessions };
}

// A raw HTTP/1.1 connection, so the test decides what each connection carries and when. Like a
// client that keeps its side open, it never closes the connection itself.
async function rawConnection(port, tls) {
  const socket = tls
    ? tlsConnect({ port, host: '127.0.0.1', rejectUnauthorized: false })
    : connect({ port, host: '127.0.0.1', allowHalfOpen: true });
  await new Promise((resolve) =>
    socket.once(tls ? 'secureConnect' : 'connect', resolve),
  );
  let received = '';
  socket.setEncoding('utf8');
  socket.on('data', (chunk) => (received += chunk));
  // The server closed its side: a client that keeps its own side open sees only 'end'.
  const closed = new Promise((resolve) => {
    socket.once('end', resolve);
    socket.once('close', resolve);
  });
  return {
    send: (path) =>
      socket.write(
        `GET ${path} HTTP/1.1\r\nhost: 127.0.0.1\r\ncookie: ${COOKIE}\r\nconnection: keep-alive\r\n\r\n`,
      ),
    received: () => received,
    closed,
    destroy: () => socket.destroy(),
  };
}

async function eventually(condition) {
  while (!condition()) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
}

const tlsDir = mkdtempSync(join(tmpdir(), 'api-drain-tls-'));
after(() => rmSync(tlsDir, { recursive: true, force: true }));

for (const tls of [false, true]) {
  test(
    `API-65 API-58 a kept-alive, an unused and a busy connection do not hold the drain past its deadline${tls ? ', over TLS' : ''}`,
    { timeout: 10_000 },
    async () => {
      const { database, auth, sessions } = testAuth();
      let lookups = 0;
      let reached;
      let release;
      const held = new Promise((resolve) => (reached = resolve));
      const released = new Promise((resolve) => (release = resolve));
      auth.api.getSession = async () => {
        lookups += 1;
        if (lookups === 2) {
          reached();
          await released;
        }
        return { user: USER, session: { id: 's-1' } };
      };
      const pair = tls && tlsPair(tlsDir, 'drain');
      const app = await createApp(database, { auth, sessions }, ORIGIN, {
        ...(pair && {
          httpsOptions: {
            key: readFileSync(pair.key),
            cert: readFileSync(pair.cert),
          },
        }),
      });
      await app.listen(0, '127.0.0.1');
      const server = app.getHttpServer();
      const { port } = server.address();
      const idle = await rawConnection(port, tls);
      idle.send('/api/me');
      await eventually(() => /\r\n\r\n[\s\S]*\}/u.test(idle.received()));
      const busy = await rawConnection(port, tls);
      busy.send('/api/me');
      await held;
      const unused = await rawConnection(port, tls);
      try {
        const draining = shutDownGracefully(app, 2_000);
        await eventually(() => !server.listening);
        release();
        assert.equal(await draining, 'drained');
        // The admitted request still completes, and its client is told not to reuse the connection.
        await busy.closed;
        assert.match(busy.received(), /^HTTP\/1\.1 200 /u);
        assert.match(busy.received(), /\r\nconnection: close\r\n/iu);
        await Promise.all([idle.closed, unused.closed]);
      } finally {
        // Only a failed run gets here with connections still open.
        for (const connection of [idle, busy, unused]) connection.destroy();
        server.closeAllConnections();
      }
    },
  );
}

test(
  'API-58 requests pipelined on one connection before the drain are all answered, and one sent during it does no harm',
  { timeout: 10_000 },
  async (t) => {
    const { database, auth, sessions } = testAuth();
    let lookups = 0;
    let release;
    const released = new Promise((resolve) => (release = resolve));
    auth.api.getSession = async () => {
      lookups += 1;
      await released;
      return { user: USER, session: { id: 's-1' } };
    };
    const app = await createApp(database, { auth, sessions }, ORIGIN);
    await app.listen(0, '127.0.0.1');
    const server = app.getHttpServer();
    const connection = await rawConnection(server.address().port, false);
    t.after(() => {
      connection.destroy();
      server.closeAllConnections();
    });
    connection.send('/api/me');
    connection.send('/api/me');
    await eventually(() => lookups === 2);
    const draining = shutDownGracefully(app, 2_000);
    await eventually(() => !server.listening);
    // Answered synchronously by the router, before any later request listener runs.
    const late = new Promise((resolve) => server.once('request', resolve));
    connection.send('/api/nope');
    await late;
    release();
    assert.equal(await draining, 'drained');
    await connection.closed;
    assert.equal(connection.received().match(/HTTP\/1\.1 200 /gu)?.length, 2);
  },
);
