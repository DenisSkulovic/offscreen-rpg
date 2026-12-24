import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createApp } from '../../dist/src/app.js';
import { createAuthnServices } from '@offscreen/authn';
import { inMemory } from '../fixtures/in-memory.mjs';

const ORIGIN = 'http://localhost:3000';

async function withApp(checkConnection, run) {
  const database = {
    close: async () => {
      void 0;
    },
    db: {},
    checkConnection,
  };
  const { auth, sessions } = createAuthnServices(database.db, {
    origin: ORIGIN,
    secret: 'health-http-only-placeholder-secret-123',
    githubClientId: 'test',
    githubClientSecret: 'test',
  });
  const app = await createApp(database, { auth, sessions }, ORIGIN);
  const client = await inMemory(app);
  try {
    return await run(client);
  } finally {
    await app.close();
  }
}

test('API-54 liveness is outside /api and never touches the database', async () => {
  await withApp(
    async () => {
      throw new Error('database down');
    },
    async ({ fetch, url }) => {
      const live = await fetch(`${url}/healthz/live`);
      assert.equal(live.status, 200);
      assert.deepEqual(await live.json(), { status: 'ok' });
      assert.equal((await fetch(`${url}/api/healthz/live`)).status, 404);
      assert.equal((await fetch(`${url}/api/health/live`)).status, 404);
    },
  );
});
