// Search and grep specification: provenance of hits (DC-45) and digest verification of the
// indexed text they read (DC-76). Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import {
  CorruptContentError,
  calculateDigest,
} from '@offscreen/text-versioning';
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

test('DC-67 DC-76 grep over indexed text that does not match its digest matches the committed text', async () => {
  const id = await newCollection(db, 'indexed-integrity');
  const body = 'the dragon sleeps\nsecret line';
  const made = await commit(db, id, [create('a.md', body)]);
  // Same byte length, different text: only a digest check can tell.
  const admin = new Client({ connectionString: must(fx).superUrl });
  await admin.connect();
  try {
    const { rowCount } = await admin.query(
      'update collection_search_text set text = upper(text) where collection_id = $1 and text_id = (select id from stored_text where scope_id = $1 and digest = $2)',
      [id, calculateDigest(body)],
    );
    assert.equal(rowCount, 1);
  } finally {
    await admin.end();
  }
  const ref = refOf(id, made.edition);
  const tampered = await runGrep(db, ref, {
    pattern: 'DRAGON',
    path: '',
    caseSensitive: true,
  });
  assert.deepEqual(tampered.results, []);
  // Case-insensitive, so narrowing on the derived text keeps the row: what is verified
  // and matched is the committed body.
  const committed = await runGrep(db, ref, {
    pattern: 'dragon',
    path: '',
    caseSensitive: false,
  });
  assert.deepEqual(
    committed.results.map((r) => r.path),
    ['a.md'],
  );
});

test('DC-67 DC-76 indexed search over search text that does not match its digest fails with the integrity error and returns no text', async () => {
  const id = await newCollection(db, 'indexed-search-integrity');
  const made = await commit(db, id, [create('a.md', 'the dragon sleeps')]);
  const admin = new Client({ connectionString: must(fx).superUrl });
  await admin.connect();
  try {
    // Same chunk bounds and a still-matching term, different text: only a digest check can tell.
    const { rowCount } = await admin.query(
      "update collection_search_text set text = 'the dragon SLEEPS' where collection_id = $1",
      [id],
    );
    assert.equal(rowCount, 1);
  } finally {
    await admin.end();
  }
  await assert.rejects(
    createDocumentCollectionServices().search.searchDocuments(
      db,
      refOf(id, made.edition),
      {
        query: 'dragon',
        mode: 'content',
        limit: 10,
        authorize: allow,
      },
    ),
    CorruptContentError,
  );
});
