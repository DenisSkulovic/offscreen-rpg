import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import test from 'node:test';
import * as root from '../../dist/index.js';

// Specification tests of the setting and of the storage built from it. The built storage is
// exercised through a loopback HTTP server that records each request it answers.

const valid = {
  OBJECT_STORAGE_BUCKET: 'offscreen-dev',
  OBJECT_STORAGE_REGION: 'us-east-1',
};

test('OBJ-1 the setting is read from the five OBJECT_STORAGE variables', () => {
  assert.deepEqual(root.readObjectStorageConfig(valid), {
    bucket: 'offscreen-dev',
    region: 'us-east-1',
    forcePathStyle: false,
  });
  assert.deepEqual(
    root.readObjectStorageConfig({
      ...valid,
      OBJECT_STORAGE_ENDPOINT: 'http://127.0.0.1:8333',
      OBJECT_STORAGE_PREFIX: 'run-1',
      OBJECT_STORAGE_FORCE_PATH_STYLE: 'true',
      UNRELATED: 'ignored',
    }),
    {
      bucket: 'offscreen-dev',
      region: 'us-east-1',
      endpoint: 'http://127.0.0.1:8333',
      prefix: 'run-1',
      forcePathStyle: true,
    },
  );
  assert.equal(
    root.readObjectStorageConfig({
      ...valid,
      OBJECT_STORAGE_FORCE_PATH_STYLE: 'false',
    }).forcePathStyle,
    false,
  );
});

test('OBJ-2 an unset or malformed setting throws an error naming the setting, not its value', () => {
  const cases = [
    ['OBJECT_STORAGE_BUCKET', undefined],
    ['OBJECT_STORAGE_BUCKET', ''],
    ['OBJECT_STORAGE_REGION', undefined],
    ['OBJECT_STORAGE_REGION', ''],
    ['OBJECT_STORAGE_ENDPOINT', 'ftp://secret-host.example'],
    ['OBJECT_STORAGE_ENDPOINT', 'not a url secret-host'],
    ['OBJECT_STORAGE_FORCE_PATH_STYLE', 'yes-secret'],
  ];
  for (const [name, value] of cases) {
    const env = { ...valid, [name]: value };
    assert.throws(
      () => root.readObjectStorageConfig(env),
      (error) =>
        error instanceof Error &&
        error.message.includes(name) &&
        (!value || !error.message.includes(value)),
      `${name}=${value}`,
    );
  }
});

/** A loopback S3 stand-in: answers PUT with 200 and everything else with 503; counts open sockets. */
async function loopback(t) {
  const requests = [];
  const server = createServer((request, response) => {
    requests.push({
      method: request.method,
      url: request.url,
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
  const sockets = new Set();
  server.on('connection', (socket) => {
    sockets.add(socket);
    socket.on('close', () => sockets.delete(socket));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  return {
    requests,
    sockets,
    endpoint: `http://127.0.0.1:${server.address().port}`,
  };
}

function withCredentials(t) {
  const before = { ...process.env };
  process.env['AWS_ACCESS_KEY_ID'] = 'AKIDOBJTEST';
  process.env['AWS_SECRET_ACCESS_KEY'] = 'test-secret';
  delete process.env['AWS_PROFILE'];
  delete process.env['AWS_SESSION_TOKEN'];
  t.after(() => {
    process.env = before;
  });
}

test('OBJ-3 the built storage addresses the configured store with default-chain credentials and sends nothing on creation', async (t) => {
  withCredentials(t);
  const { requests, endpoint } = await loopback(t);
  const storage = root.createObjectStorage({
    bucket: 'offscreen-dev',
    region: 'us-east-1',
    endpoint,
    prefix: 'run-1',
    forcePathStyle: true,
  });
  await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(requests.length, 0);
  assert.equal(
    await storage.putIfAbsent('a/b', Buffer.from('x'), 'text/plain'),
    'written',
  );
  assert.equal(requests.length, 1);
  const [put] = requests;
  assert.equal(put.method, 'PUT');
  assert.equal(put.url.split('?')[0], '/offscreen-dev/run-1/a/b');
  assert.equal(put.headers['if-none-match'], '*');
  assert.match(put.headers.authorization, /Credential=AKIDOBJTEST\//);
  assert.match(put.headers.authorization, /\/us-east-1\/s3\//);
});

test('OBJ-4 the built storage makes one attempt: a throttled read is unavailable after one request', async (t) => {
  withCredentials(t);
  const { requests, endpoint } = await loopback(t);
  const storage = root.createObjectStorage({
    bucket: 'offscreen-dev',
    region: 'us-east-1',
    endpoint,
    forcePathStyle: true,
  });
  await assert.rejects(
    () => storage.get('a', 8),
    (e) => e instanceof root.ObjectStorageError && e.code === 'unavailable',
  );
  assert.equal(requests.length, 1);
});

test('OBJ-32 destroy closes the connections of the built storage', async (t) => {
  withCredentials(t);
  const { sockets, endpoint } = await loopback(t);
  const storage = root.createObjectStorage({
    bucket: 'offscreen-dev',
    region: 'us-east-1',
    endpoint,
    forcePathStyle: true,
  });
  await storage.putIfAbsent('a', Buffer.from('x'), 'text/plain');
  assert.equal(sockets.size, 1, 'the connection is kept alive after a call');
  storage.destroy();
  const deadline = Date.now() + 2000;
  while (sockets.size > 0 && Date.now() < deadline) {
    await new Promise((resolve) => setTimeout(resolve, 10));
  }
  assert.equal(sockets.size, 0);
});

test('OBJ-34 the built storage sends one DELETE for the key under its prefix', async (t) => {
  withCredentials(t);
  const { requests, endpoint } = await loopback(t);
  const storage = root.createObjectStorage({
    bucket: 'offscreen-dev',
    region: 'us-east-1',
    endpoint,
    prefix: 'run-1',
    forcePathStyle: true,
  });
  await storage.delete('a/b').catch(() => undefined);
  assert.equal(requests.length, 1);
  assert.equal(requests[0].method, 'DELETE');
  assert.equal(requests[0].url.split('?')[0], '/offscreen-dev/run-1/a/b');
});
