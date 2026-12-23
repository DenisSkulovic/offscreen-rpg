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

test('API-28 a probe is never refused for its rate', async () => {
  await withApp(
    async () => {
      void 0;
    },
    async ({ fetch, url }) => {
      const statuses = new Set();
      for (let asked = 0; asked <= 300; asked += 1) {
        const answer = await fetch(`${url}/healthz/live`);
        await answer.arrayBuffer();
        statuses.add(answer.status);
      }
      assert.deepEqual([...statuses], [200]);
    },
  );
});

test('API-55 readiness reflects the database and recovers', async () => {
  let up = true;
  await withApp(
    async () => {
      if (!up) throw new Error('postgres://user:secret@host/db refused');
    },
    async ({ fetch, url }) => {
      assert.equal((await fetch(`${url}/healthz/ready`)).status, 200);
      up = false;
      const down = await fetch(`${url}/healthz/ready`);
      assert.equal(down.status, 503);
      assert.ok(!(await down.text()).includes('secret'));
      up = true;
      assert.equal((await fetch(`${url}/healthz/ready`)).status, 200);
    },
  );
});

test('API-36 responses carry helmet headers', async () => {
  await withApp(
    async () => {
      void 0;
    },
    async ({ fetch, url }) => {
      const response = await fetch(`${url}/healthz/live`);
      assert.equal(response.headers.get('x-content-type-options'), 'nosniff');
      assert.equal(response.headers.get('x-powered-by'), null);
    },
  );
});
