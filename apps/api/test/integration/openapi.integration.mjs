// The page over the API's description, through the assembled application.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { createAuthnServices } from '@offscreen/authn';
import { createApp } from '../../dist/src/app.js';
import { OpenApiDocumentClient } from '../../dist/src/openapi/openapi-document.client.js';
import { inMemory } from '../fixtures/in-memory.mjs';

const ORIGIN = 'http://localhost:3000';

async function withApp(serve, run) {
  const { auth, sessions } = createAuthnServices(
    {},
    {
      origin: ORIGIN,
      secret: 'openapi-placeholder-secret-1234567890',
      githubClientId: 'test',
      githubClientSecret: 'test',
    },
  );
  const database = { db: {}, close: async () => undefined };
  const app = await createApp(database, { auth, sessions }, ORIGIN);
  serve(app);
  const { fetch, url } = await inMemory(app);
  try {
    await run((path) => fetch(`${url}${path}`));
  } finally {
    await app.close();
  }
}

test('API-82 the page and its assets load without a session and under the content security policy', async () => {
  const client = new OpenApiDocumentClient();
  await withApp(
    (app) => client.serve(app),
    async (get) => {
      const page = await get('/api/docs');
      assert.equal(page.status, 200);
      assert.match(page.headers.get('content-type'), /text\/html/);
      const html = await page.text();
      const scripts = [...html.matchAll(/<script([^>]*)>([^<]*)</g)];
      assert.notEqual(scripts.length, 0);
      for (const [, attributes, inline] of scripts) {
        assert.equal(inline.trim(), '', 'an inline script would be blocked');
        const [, source] = /src="([^"]+)"/.exec(attributes);
        const asset = await get(new URL(source, `${ORIGIN}/api/docs`).pathname);
        assert.equal(asset.status, 200, source);
        await asset.arrayBuffer();
      }
    },
  );
});

test('API-82 the served description holds the routes this process serves, and no other', async () => {
  const client = new OpenApiDocumentClient();
  await withApp(
    (app) => client.serve(app),
    async (get) => {
      const { paths } = await (await get('/api/docs/json')).json();
      assert.ok('/api/me' in paths);
      // Registered with neither the story settings nor the staff entry.
      assert.ok(!('/api/stories' in paths));
      assert.ok(!('/api/admin/me' in paths));
    },
  );
});

test('API-82 without the local entry both paths are not available', async () => {
  await withApp(
    () => undefined,
    async (get) => {
      for (const path of ['/api/docs', '/api/docs/json']) {
        const answer = await get(path);
        assert.equal(answer.status, 404);
        assert.equal((await answer.json()).code, 'not_available');
      }
    },
  );
});
