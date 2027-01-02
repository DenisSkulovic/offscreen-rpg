// The drain of real connections: what a listening server does with the sockets it holds.
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import type { Server } from 'node:http';
import { once } from 'node:events';
import { connect } from 'node:net';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { connect as tlsConnect } from 'node:tls';
import { afterAll, expect, onTestFinished, test } from 'vitest';
import type { INestApplication } from '@nestjs/common';
import type { StoryPlay } from '@offscreen/story-play';
import { createApp, type CreateAppOptions } from '../../src/app.js';
import { apiHost } from '../fixtures/api-host.js';
import {
  authnOver,
  COOKIE,
  database,
  ORIGIN,
  ownerTag,
  SIGNED_IN,
  type Lookup,
} from '../fixtures/api-app.js';
import { aborted } from '../fixtures/stream-abort.js';
import { stub } from '../fixtures/stub.js';
import { tlsPair } from '../fixtures/tls-pair.js';

const STORY = '11111111-1111-4111-8111-111111111111';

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
  const authn = authnOver(over.db, lookup);
  const app: INestApplication<Server> = await createApp(
    over,
    authn,
    ORIGIN,
    options,
  );
  await app.listen(0, '127.0.0.1');
  const server = app.getHttpServer();
  const address = server.address();
  assert.ok(typeof address === 'object' && address !== null);
  return { app, server, port: address.port, owner: ownerTag(authn) };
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

type Subscribe = StoryPlay['progress']['subscribe'];

/** The player's stream over a source that sends `first` notices and then waits, as Story Play's does. */
const notices =
  (first: number): Subscribe =>
  (_actor, storyId, signal) => {
    assert.ok(signal);
    async function* source(leave: AbortSignal) {
      for (let sent = 0; sent < first; sent += 1) {
        yield { storyId };
      }
      await aborted(leave);
      return 'left' as const;
    }
    return Promise.resolve(source(signal));
  };

/** Where an open stream can be when the drain begins: what it waits for, and what it has sent. */
const STREAMS = [
  { at: 'that has sent a notice', sent: 1, held: 'nothing' },
  { at: 'still waiting for its first notice', sent: 0, held: 'nothing' },
  { at: 'still subscribing', sent: 0, held: 'subscription' },
  { at: 'admitted before and opened after it', sent: 0, held: 'session' },
] as const;

for (const { at, sent, held } of STREAMS) {
  test(`API-65 a drain ends an event stream ${at}, cleanly and without a payload`, async () => {
    const reached = gate();
    const answer = gate();
    const hold = async (step: typeof held) => {
      if (step === held) {
        reached.open();
        await answer.opened;
      }
    };
    let subscribed = false;
    const subscribe: Subscribe = async (actor, storyId, signal) => {
      subscribed = true;
      await hold('subscription');
      return notices(sent)(actor, storyId, signal);
    };
    const { app, server, port, owner } = await listening(
      async () => {
        await hold('session');
        return SIGNED_IN;
      },
      {
        story: {
          storyPlay: stub<StoryPlay>({
            progress: stub<StoryPlay['progress']>({ subscribe }),
          }),
        },
      },
    );
    const stream = await rawConnection(port, false);
    onTestFinished(() => {
      stream.destroy();
      server.closeAllConnections();
    });
    stream.send(`/api/stories/${STORY}/events?owner=${owner}`);
    if (held === 'nothing') {
      await eventually(() =>
        sent ? stream.received().includes('data: ') : subscribed,
      );
    } else {
      await reached.opened;
    }
    const before = stream.received().match(/^data: /gmu)?.length ?? 0;
    const draining = apiHost().shutDownGracefully(app, 2_000);
    await eventually(() => !server.listening);
    answer.open();
    assert.equal(await draining, 'drained');
    await stream.closed;
    // A browser reconnects after a whole event stream, and after nothing else.
    assert.match(stream.received(), /^HTTP\/1\.1 200 /u);
    assert.match(
      stream.received(),
      /\r\ncontent-type: text\/event-stream\r\n/iu,
    );
    assert.ok(stream.received().endsWith('\r\n0\r\n\r\n'), stream.received());
    assert.equal(stream.received().match(/^data: /gmu)?.length ?? 0, before);
    assert.doesNotMatch(stream.received(), /^event: /mu);
  });
}

test('API-39 during a drain a stream its reader may not see is refused, not opened', async () => {
  const reached = gate();
  const answer = gate();
  const { app, server, port, owner } = await listening(
    () => Promise.resolve(SIGNED_IN),
    {
      story: {
        storyPlay: stub<StoryPlay>({
          progress: stub<StoryPlay['progress']>({
            subscribe: async () => {
              reached.open();
              await answer.opened;
              return { refused: 'not_found' };
            },
          }),
        }),
      },
    },
  );
  const stream = await rawConnection(port, false);
  onTestFinished(() => {
    stream.destroy();
    server.closeAllConnections();
  });
  stream.send(`/api/stories/${STORY}/events?owner=${owner}`);
  await reached.opened;

  const draining = apiHost().shutDownGracefully(app, 2_000);
  await eventually(() => !server.listening);
  answer.open();

  expect(await draining).toBe('drained');
  await stream.closed;
  expect(stream.received()).toMatch(/^HTTP\/1\.1 404 /u);
});
