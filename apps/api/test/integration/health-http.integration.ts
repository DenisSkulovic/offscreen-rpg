import assert from 'node:assert/strict';
import { test } from 'vitest';
import { database, withApp } from '../fixtures/api-app.js';

test('API-54 liveness is outside /api and never touches the database', async () => {
  const over = database({
    checkConnection: () => Promise.reject(new Error('database down')),
  });
  await withApp({ over }, async ({ fetch, url }) => {
    const live = await fetch(`${url}/healthz/live`);
    assert.equal(live.status, 200);
    assert.deepEqual(await live.json(), { status: 'ok' });
    assert.equal((await fetch(`${url}/api/healthz/live`)).status, 404);
    assert.equal((await fetch(`${url}/api/health/live`)).status, 404);
  });
});
