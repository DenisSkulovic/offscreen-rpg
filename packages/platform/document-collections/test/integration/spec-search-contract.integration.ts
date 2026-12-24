// Search and grep specification: provenance of hits (DC-45) and digest verification of the
// indexed text they read (DC-76). Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type { Db } from '@offscreen/db';

import { provision, type CollectionsFixture } from '../fixtures/postgres.js';
import {
  alice,
  commit,
  create,
  newCollection,
  refOf,
  runGrep,
} from '../fixtures/search.js';
import { must } from '../fixtures/must.js';
import { createDocumentCollectionServices } from '../../src/document-collections.module.js';

let fx: CollectionsFixture | undefined;
let db: Db;
before(async () => {
  fx = await provision();
  db = fx.runtime;
});
after(async () => {
  await fx?.cleanup();
});

const allow = (): Promise<void> => Promise.resolve();

/** The document and version ids live at an exact edition, keyed by path. */
async function liveAt(collectionId: string, edition: number) {
  const page = await createDocumentCollectionServices().members.listDocuments(
    db,
    alice,
    {
      ref: refOf(collectionId, edition),
    },
  );
  assert.ok(page.kind === 'ok', JSON.stringify(page));
  return new Map(
    page.documents.map((d) => [d.path, [d.documentId, d.versionId]]),
  );
}

test('DC-45 DC-50 DC-51 every search hit carries the document id and version id live at the searched edition', async () => {
  const id = await newCollection(db, 'provenance-search');
  const first = await commit(db, id, [
    create('a.md', 'the dragon sleeps'),
    create('b.md', 'a dragon wakes'),
  ]);
  const a = must(first.changed.find((c) => c.path === 'a.md'));
  await commit(db, id, [
    {
      kind: 'update',
      documentId: a.documentId,
      expectedVersionId: a.versionId,
      body: 'the dragon flies',
    },
  ]);
  for (const edition of [first.edition, first.edition + 1]) {
    const live = await liveAt(id, edition);
    for (const [query, mode] of [
      ['dragon', 'content'],
      ['.md', 'metadata'],
    ] as const) {
      const result =
        await createDocumentCollectionServices().search.searchDocuments(
          db,
          refOf(id, edition),
          {
            query,
            mode,
            limit: 10,
            authorize: allow,
          },
        );
      assert.ok(result.kind === 'ok', JSON.stringify(result));
      assert.equal(result.items.length, 2);
      for (const item of result.items) {
        assert.deepEqual(
          [item.documentId, item.versionId],
          live.get(item.path),
          `${mode} ${item.path} at edition ${String(edition)}`,
        );
      }
    }
  }
});

test('DC-45 every grep match carries the document id and version id live at the grepped edition', async () => {
  const id = await newCollection(db, 'provenance-grep');
  const made = await commit(db, id, [create('a.md', 'the dragon sleeps')]);
  const live = await liveAt(id, made.edition);
  const out = await runGrep(db, refOf(id, made.edition), {
    pattern: 'dragon',
    path: '',
    caseSensitive: true,
  });
  assert.equal(out.results.length, 1);
  for (const result of out.results) {
    const { documentId, path } = result;
    const versionId = (result as { versionId?: string }).versionId;
    assert.deepEqual([documentId, versionId], live.get(path));
  }
});
