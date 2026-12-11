import assert from 'node:assert/strict';
import { test } from 'node:test';
import { CodecBusyError } from '@offscreen/text-versioning';
import { ID, withApp } from './fixtures/library-app.mjs';

const DOC = `collections/${ID}/editions/3/documents/${ID}`;

test('API-14 API-20 API-35 the catalogue passes the actor and query; public and bad cursors are refused', async () => {
  const seen = [];
  const listCollections = async (_db, actor, options) => {
    seen.push([actor, options]);
    if (options.scope === 'public') return { kind: 'not-available' };
    if (options.cursor) return { kind: 'invalid-cursor' };
    return { kind: 'ok', items: [] };
  };
  await withApp({ collectionOperations: { listCollections } }, async (get) => {
    const base = 'collections?usableAsStoryReference=true&scope=';
    const ok = await get(`${base}mine`);
    assert.deepEqual([ok.status, ok.body], [200, { items: [] }]);
    assert.equal(ok.headers.get('cache-control'), 'private, no-store');
    assert.equal((await get(`${base}public`)).status, 404);
    assert.equal((await get(`${base}mine&cursor=x`)).status, 400);
    assert.equal((await get(`${base}mine&actor=x`)).status, 400);
    assert.equal((await get('collections?scope=mine')).status, 400);
    assert.deepEqual(seen[0], [{ userId: 'user-1' }, { scope: 'mine' }]);
  });
});

test('API-21 API-45 preview: a bad range is 400, a concealed body is the generic 404, busy is 503 with Retry-After', async () => {
  let outcome;
  const previewDocument = async () => {
    if (outcome === 'busy') throw new CodecBusyError();
    return { kind: outcome };
  };
  await withApp({ collectionOperations: { previewDocument } }, async (get) => {
    outcome = 'invalid-range';
    assert.equal((await get(DOC)).status, 400);
    outcome = 'not-available';
    const hidden = await get(DOC);
    assert.deepEqual([hidden.status, hidden.body.code], [404, 'not_available']);
    outcome = 'busy';
    const busy = await get(DOC);
    assert.deepEqual([busy.status, busy.body.code], [503, 'content_busy']);
    assert.equal(busy.headers.get('retry-after'), '1');
  });
});
