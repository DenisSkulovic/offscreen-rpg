import assert from 'node:assert/strict';
import { test } from 'node:test';
import { readStoryArchiveEnabled } from '../dist/src/config/env.schema.js';
import { ID, withApp } from './fixtures/library-app.mjs';

const LIST = `stories/${ID}/archive`;
const DOC = `${LIST}/${ID}/documents/${ID}`;

test('API-3 boot matrix: only unfiltered-poc in development-poc enables the archive', () => {
  const on = {
    OFFSCREEN_STORY_ARCHIVE: 'unfiltered-poc',
    OFFSCREEN_DEPLOYMENT: 'development-poc',
  };
  assert.equal(readStoryArchiveEnabled(on), true);
  assert.equal(readStoryArchiveEnabled({}), false);
  assert.equal(
    readStoryArchiveEnabled({ OFFSCREEN_DEPLOYMENT: 'production' }),
    false,
  );
  for (const env of [
    { OFFSCREEN_STORY_ARCHIVE: 'unfiltered-poc' },
    { ...on, OFFSCREEN_DEPLOYMENT: 'staging' },
    { ...on, OFFSCREEN_DEPLOYMENT: 'production' },
    { ...on, OFFSCREEN_STORY_ARCHIVE: 'on' },
    { ...on, OFFSCREEN_STORY_ARCHIVE: '' },
    { OFFSCREEN_DEPLOYMENT: 'other' },
  ]) {
    assert.throws(() => readStoryArchiveEnabled(env), /OFFSCREEN_/);
  }
});

test('API-3 the archive routes do not exist unless enabled', async () => {
  await withApp({}, async (get) => {
    for (const path of [LIST, `${DOC}?versionId=${ID}`, `${DOC}/history`]) {
      assert.equal((await get(path)).status, 404);
    }
  });
});

test('API-14 API-21 enabled: shapes, range and cursor refusals, concealment', async () => {
  const calls = [];
  const operations = {
    readArchiveDocuments: async (_db, _actor, input) =>
      input.cursor
        ? { kind: 'invalid-cursor' }
        : { kind: 'ok', publicationId: ID, edition: 2, items: [] },
    readArchiveDocument: async (_db, _actor, input) => {
      calls.push(input.range);
      return { kind: input.range ? 'invalid-range' : 'not-available' };
    },
    readDocumentHistory: async () => ({
      kind: 'ok',
      versions: [],
      nextBeforeEdition: 3,
    }),
  };
  await withApp({ storyArchive: { operations } }, async (get) => {
    assert.deepEqual((await get(LIST)).body, {
      publicationId: ID,
      edition: 2,
      items: [],
    });
    assert.equal((await get(`${LIST}?cursor=x`)).status, 400);
    assert.equal((await get(`${LIST}?spoilers=true`)).status, 400);
    assert.equal((await get(DOC)).status, 400);
    assert.equal((await get(`${DOC}?versionId=${ID}`)).status, 404);
    assert.equal((await get(`${DOC}?versionId=${ID}&end=9`)).status, 400);
    assert.deepEqual(calls, [undefined, { start: 0, end: 9 }]);
    assert.deepEqual((await get(`${DOC}/history`)).body, {
      versions: [],
      nextCursor: 3,
    });
  });
});
