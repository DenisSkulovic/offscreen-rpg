// The page over the API's description, through the assembled application.
import assert from 'node:assert/strict';
import { test } from 'vitest';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { ORIGIN, withApp as serve } from '../fixtures/api-app.js';
import { bodyOf } from '../fixtures/in-memory.js';
import { OpenApiDocumentClient } from '../../src/openapi/openapi-document.client.js';

const withApp = (
  prepare: (app: NestExpressApplication) => void,
  run: (get: (path: string) => Promise<Response>) => Promise<void>,
) =>
  serve({ prepare }, ({ fetch, url }) => run((path) => fetch(`${url}${path}`)));

test('API-82 the page and its assets load without a session and under the content security policy', async () => {
  const client = new OpenApiDocumentClient();
  await withApp(
    (app) => {
      client.serve(app);
    },
    async (get) => {
      const page = await get('/api/docs');
      assert.equal(page.status, 200);
      assert.match(page.headers.get('content-type') ?? '', /text\/html/);
      const html = await page.text();
      const scripts = [...html.matchAll(/<script([^>]*)>([^<]*)</g)];
      assert.notEqual(scripts.length, 0);
      for (const [, attributes = '', inline = ''] of scripts) {
        assert.equal(inline.trim(), '', 'an inline script would be blocked');
        const source = /src="([^"]+)"/.exec(attributes)?.[1];
        assert.ok(source, attributes);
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
    (app) => {
      client.serve(app);
    },
    async (get) => {
      const { paths } = await bodyOf(await get('/api/docs/json'));
      assert.ok(typeof paths === 'object' && paths !== null);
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
        assert.equal((await bodyOf(answer)).code, 'not_available');
      }
    },
  );
});
