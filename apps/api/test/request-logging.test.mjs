/* global fetch */
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createLogger } from '@offscreen/observability';
import { createApp } from '../dist/src/app.js';
import { createAuth } from '@offscreen/authn';

const ORIGIN = 'http://localhost:3000';

test('completion logs carry only safe fields, for success, 404, refusal and other methods', async () => {
  const lines = [];
  const logger = createLogger(
    { serviceName: 'game-api' },
    { write: (l) => lines.push(JSON.parse(l)) },
  );
  const database = {
    close: async () => {},
    db: {},
    checkConnection: async () => {},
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
      'service',
      'status',
      'time',
    ]);
  }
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
