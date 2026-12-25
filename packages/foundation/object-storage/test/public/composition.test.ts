import { Agent, createServer } from 'node:http';
import type { IncomingHttpHeaders, Server } from 'node:http';
import type { Socket } from 'node:net';
import { duplexPair } from 'node:stream';
import type { Duplex } from 'node:stream';
import { setImmediate as turn } from 'node:timers/promises';

import * as root from '@offscreen/object-storage';
import { expect, test, vi } from 'vitest';

import { thrownBy } from '../fixtures/failure.js';
import { storageError } from '../fixtures/storage-error.js';

// The storage that the built package's createObjectStorage returns, through its own export map, with
// the real SDK over connections in memory: the server records each request it answers, and nothing
// listens. Real sockets and a real store are in test/integration.

/** One connection to `server` over a pair in memory, with what node's HTTP client calls on a socket. */
function connectionTo(server: Server): Duplex {
  const [client, remote] = duplexPair();
  for (const side of [client, remote]) {
    const none = () => side;
    Object.assign(side, {
      setKeepAlive: none,
      setNoDelay: none,
      setTimeout: none,
      ref: none,
      unref: none,
    });
  }
  client.once('close', () => remote.destroy());
  server.emit('connection', remote);
  return client;
}

interface SentRequest {
  readonly method: string | undefined;
  readonly url: string;
  readonly headers: IncomingHttpHeaders;
}

/**
 * The built storage over an S3 stand-in, with default-chain credentials in the environment. The
 * stand-in answers PUT with 200 and everything else with 503, and counts open connections.
 */
function setup(config: Partial<root.ObjectStorageConfig> = {}) {
  vi.stubEnv('AWS_ACCESS_KEY_ID', 'AKIDOBJTEST');
  vi.stubEnv('AWS_SECRET_ACCESS_KEY', 'test-secret');
  vi.stubEnv('AWS_PROFILE', undefined);
  vi.stubEnv('AWS_SESSION_TOKEN', undefined);
  const requests: SentRequest[] = [];
  const server = createServer((request, response) => {
    requests.push({
      method: request.method,
      url: request.url ?? '',
      headers: request.headers,
    });
    request.resume();
    request.on('end', () => {
      if (request.method === 'PUT') {
        response.writeHead(200).end();
      } else {
        response
          .writeHead(503, { 'content-type': 'application/xml' })
          .end(
            '<Error><Code>SlowDown</Code><Message>slow down</Message></Error>',
          );
      }
    });
  });
  const sockets = new Set<Socket>();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  vi.spyOn(Agent.prototype, 'createConnection').mockImplementation(() =>
    connectionTo(server),
  );
  const storage = root.createObjectStorage({
    bucket: 'offscreen-dev',
    region: 'us-east-1',
    endpoint: 'http://store.example:8333',
    forcePathStyle: true,
    ...config,
  });
  return { storage, requests, sockets };
}

/** The method and path of each request. */
function targetsOf(requests: readonly SentRequest[]) {
  return requests.map(({ method, url }) => [method, url.split('?')[0]]);
}

test('OBJ-35 the built storage sends nothing on creation', async () => {
  const { requests } = setup();

  await turn();

  expect(requests).toStrictEqual([]);
});

test('OBJ-3 OBJ-36 the built storage addresses the configured store with default-chain credentials', async () => {
  const { storage, requests } = setup({ prefix: 'run-1' });

  const result = await storage.putIfAbsent(
    'a/b',
    Buffer.from('x'),
    'text/plain',
  );

  expect(result).toBe('written');
  expect(targetsOf(requests)).toStrictEqual([
    ['PUT', '/offscreen-dev/run-1/a/b'],
  ]);
  expect(requests[0]?.headers).toMatchObject({
    'if-none-match': '*',
    host: 'store.example:8333',
  });
  expect(requests[0]?.headers.authorization).toMatch(
    /Credential=AKIDOBJTEST\//,
  );
  expect(requests[0]?.headers.authorization).toMatch(/\/us-east-1\/s3\//);
});

test('OBJ-4 the built storage makes one attempt: a throttled read is unavailable after one request', async () => {
  const { storage, requests } = setup();

  const error = await thrownBy(storage.get('a', 8));

  expect(error).toBeInstanceOf(root.ObjectStorageError);
  expect(error).toMatchObject(storageError('unavailable'));
  expect(requests).toHaveLength(1);
});

test('OBJ-32 destroy closes the connections of the built storage', async () => {
  const { storage, sockets } = setup();
  await storage.putIfAbsent('a', Buffer.from('x'), 'text/plain');
  // The connection is kept alive after a call.
  expect(sockets.size).toBe(1);

  storage.destroy();
  await turn();

  expect(sockets.size).toBe(0);
});

test('OBJ-34 OBJ-41 the built storage sends one DELETE for the key under its prefix', async () => {
  const { storage, requests } = setup({ prefix: 'run-1' });

  const error = await thrownBy(storage.delete('a/b'));

  expect(error).toMatchObject(storageError('unavailable'));
  expect(targetsOf(requests)).toStrictEqual([
    ['DELETE', '/offscreen-dev/run-1/a/b'],
  ]);
});

test('OBJ-3 virtual-hosted addressing puts the bucket in the host name', async () => {
  const { storage, requests } = setup({
    region: 'eu-west-1',
    forcePathStyle: false,
  });

  await storage.putIfAbsent('a', Buffer.from('x'), 'text/plain');

  expect(targetsOf(requests)).toStrictEqual([['PUT', '/a']]);
  expect(requests[0]?.headers.host).toBe('offscreen-dev.store.example:8333');
  expect(requests[0]?.headers.authorization).toMatch(/\/eu-west-1\/s3\//);
});
