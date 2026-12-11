import assert from 'node:assert/strict';
import { once } from 'node:events';
import { request as httpRequest } from 'node:http';
import { test } from 'node:test';
import express from 'express';
import { createLogger } from '@offscreen/observability';
import { createApp } from '../dist/src/app.js';
import { requestLogging } from '../dist/src/bootstrap/request-logging.js';
import { assignRequestId } from '../dist/src/bootstrap/request-id.js';
import { createAuth } from '@offscreen/authn';

const ORIGIN = 'http://localhost:3000';

test('API-48 API-62 completion logs carry only safe fields, for success, 404, refusal and other methods', async () => {
  const lines = [];
  const logger = createLogger(
    { serviceName: 'game-api' },
    { write: (l) => lines.push(JSON.parse(l)) },
  );
  const database = {
    close: async () => {
      void 0;
    },
    db: {},
    checkConnection: async () => {
      void 0;
    },
  };
  const auth = createAuth(database.db, {
    origin: ORIGIN,
    secret: 'request-logging-placeholder-secret-1234',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  let flushed = 0;
  const app = await createApp(database, auth, ORIGIN, {
    logger,
    onShutdown: async () => void flushed++,
  });
  await app.listen(0, '127.0.0.1');
  const url = await app.getUrl();
  await fetch(`${url}/healthz/live`);
  await fetch(`${url}/api/nothing-here?token=SECRET-QUERY`, {
    headers: { cookie: 'session=SECRET-COOKIE' },
  });
  await fetch(`${url}/api/anything`, {
    method: 'POST',
    headers: { origin: 'http://evil.example' },
  });
  await fetch(`${url}/healthz/live`, {
    method: 'PROPFIND',
    headers: { origin: ORIGIN },
  });
  await app.close();
  const completions = lines.filter((l) => l.msg === 'request completed');
  assert.deepEqual(
    completions.map((l) => l.method),
    ['GET', 'GET', 'POST', 'OTHER'],
  );
  assert.deepEqual(
    completions.slice(0, 3).map((l) => l.status),
    [200, 404, 403],
  );
  for (const record of completions) {
    assert.match(record.requestId, /^[0-9a-f-]{36}$/);
    assert.deepEqual(Object.keys(record).sort(), [
      'level',
      'method',
      'msg',
      'requestId',
      'responseTime',
      // Only a matched, listed route is named.
      ...(record.route ? ['route'] : []),
      'service',
      'status',
      'time',
    ]);
  }
  assert.deepEqual(
    completions.map((l) => l.route),
    ['/healthz/live', undefined, undefined, undefined],
  );
  const text = JSON.stringify(lines);
  for (const secret of [
    'SECRET-QUERY',
    'SECRET-COOKIE',
    'evil.example',
    'nothing-here',
    'PROPFIND',
  ]) {
    assert.ok(!text.includes(secret), secret);
  }
  assert.equal(flushed, 1);
});

/**
 * Serves one request with `handler` behind the real middleware, lets `client` read or
 * abandon the response, and returns every record written for it.
 */
async function recordsFor(handler, client) {
  const lines = [];
  const logger = createLogger(
    { serviceName: 'game-api' },
    { write: (l) => lines.push(JSON.parse(l)) },
  );
  const server = express();
  // As `createApp` composes them: the request id first.
  server.use(assignRequestId);
  server.use(requestLogging(logger));
  let handled;
  let closed;
  const reached = new Promise((resolve) => (handled = resolve));
  const over = new Promise((resolve) => (closed = resolve));
  server.get('/things/:id', (request, response) => {
    // Registered after the middleware's own listeners, so its record is written by now.
    response.once('close', closed);
    handler(request, response);
    handled();
  });
  const listening = server.listen(0, '127.0.0.1');
  await once(listening, 'listening');
  const outgoing = httpRequest({
    port: listening.address().port,
    host: '127.0.0.1',
    path: '/things/SECRET-PATH?token=SECRET-QUERY',
    headers: { authorization: 'Bearer SECRET-BEARER' },
    agent: false,
  });
  outgoing.on('error', () => {
    void 0;
  });
  outgoing.end();
  await client(outgoing, reached);
  await over;
  listening.closeAllConnections();
  listening.close();
  assert.ok(!JSON.stringify(lines).includes('SECRET'), 'no raw content');
  return lines;
}

const readAll = async (outgoing) => {
  const [response] = await once(outgoing, 'response');
  response.resume();
  await once(response, 'end');
};
const leaveBeforeHeaders = async (outgoing, reached) => {
  await reached;
  outgoing.destroy();
};
const leaveAfterFirstChunk = async (outgoing) => {
  const [response] = await once(outgoing, 'response');
  response.on('error', () => {
    void 0;
  });
  await once(response, 'data');
  outgoing.destroy();
};

const COMMON = [
  'level',
  'method',
  'msg',
  'requestId',
  'responseTime',
  'service',
];
const terminalCases = [
  {
    name: 'a completed 200',
    handler: (_request, response) => response.end('ok'),
    client: readAll,
    expected: { msg: 'request completed', level: 'info', status: 200 },
  },
  {
    name: 'a completed 500',
    handler: (_request, response) => {
      response.err = new Error('SECRET-ERROR');
      response.statusCode = 500;
      response.end('SECRET-BODY');
    },
    client: readAll,
    expected: { msg: 'request failed', level: 'error', status: 500 },
  },
  {
    name: 'a completed streaming response',
    handler: (_request, response) => {
      response.write('first');
      setImmediate(() => response.end('last'));
    },
    client: readAll,
    expected: { msg: 'request completed', level: 'info', status: 200 },
  },
  {
    name: 'a disconnect before the headers',
    handler: () => {
      void 0;
    },
    client: leaveBeforeHeaders,
    expected: { msg: 'request aborted', level: 'info' },
  },
  {
    name: 'a disconnect after the headers',
    handler: (_request, response) => response.write('SECRET-CHUNK'),
    client: leaveAfterFirstChunk,
    expected: { msg: 'request aborted', level: 'info', status: 200 },
  },
  {
    // `pino-http` takes its error callbacks for a 5xx status, finished or not.
    name: 'a disconnect before the headers of a response already marked 500',
    handler: (_request, response) => {
      response.err = new Error('SECRET-ERROR');
      response.statusCode = 500;
    },
    client: leaveBeforeHeaders,
    expected: { msg: 'request aborted', level: 'info' },
  },
];

for (const { name, handler, client, expected } of terminalCases) {
  test(`API-48 ${name} writes one terminal record`, async () => {
    const records = await recordsFor(handler, client);
    assert.equal(records.length, 1);
    const [record] = records;
    assert.deepEqual(
      Object.fromEntries(
        Object.keys(expected).map((key) => [key, record[key]]),
      ),
      expected,
    );
    assert.deepEqual(
      Object.keys(record).sort(),
      [...COMMON, ...('status' in expected ? ['status'] : []), 'time'].sort(),
    );
    assert.equal(record.method, 'GET');
    assert.match(record.requestId, /^[0-9a-f-]{36}$/);
    assert.ok(record.responseTime >= 0);
  });
}
