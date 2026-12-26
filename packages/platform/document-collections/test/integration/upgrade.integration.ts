// Migration 0005, which gave each collection its own bodies and search text, over collections written
// before it. Requires DB_TEST_ADMIN_URL.
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { afterAll, beforeAll, test } from 'vitest';
import type { Client } from 'pg';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import {
  alice,
  allow,
  refOf,
  services,
  textAt,
} from '../fixtures/collections.js';
import { must } from '../fixtures/must.js';

interface OldVersion {
  readonly collectionId: string;
  readonly documentId: string;
  readonly from: number;
  readonly to: number | null;
  readonly path: string;
  readonly body: string;
}

const mine = randomUUID();

const other = randomUUID();

const LAST_EDITION = new Map<string, number>([
  [mine, 3],
  [other, 1],
]);

const edited = { collectionId: mine, documentId: randomUUID(), path: 'e.md' };

const common = { from: 1, to: null, path: 'c.md', body: 'common text' };

/** One document edited, one removed, and one body that both collections hold. */
const VERSIONS: readonly OldVersion[] = [
  { ...edited, from: 1, to: 2, body: 'legacy one' },
  { ...edited, from: 2, to: null, body: 'current two' },
  {
    collectionId: mine,
    documentId: randomUUID(),
    from: 2,
    to: 3,
    path: 'r.md',
    body: 'removed text',
  },
  { ...common, collectionId: mine, documentId: randomUUID() },
  { ...common, collectionId: other, documentId: randomUUID() },
];

let made: TestDatabase | undefined;

beforeAll(async () => {
  made = await createTestDatabase({ upTo: '0004_stories' });
  const client = await made.openClient('admin');
  try {
    await seed(client);
  } finally {
    await client.end();
  }
  await made.migrate();
});

afterAll(() => made?.close());

function sha(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex');
}

/** Rows as the schema of 0004 held them, with a Story that uses edition 1 of `mine`. */
async function seed(client: Client) {
  const insert = (table: string, row: Record<string, unknown>) => {
    const columns = Object.keys(row);
    const places = columns.map((_, at) => `$${String(at + 1)}`);
    return client.query(
      `
        INSERT INTO
          ${table} (${columns.join(', ')})
        VALUES
          (${places.join(', ')})
        ON CONFLICT DO NOTHING
      `,
      Object.values(row),
    );
  };
  await client.query('SET session_replication_role = replica');
  for (const [id, last] of LAST_EDITION) {
    await insert('document_collection', {
      id,
      creator_user_id: alice.userId,
      creation_operation_id: randomUUID(),
      creation_digest: '0'.repeat(64),
      mode: 'ordinary',
    });
    await insert('collection_grant', {
      collection_id: id,
      user_id: alice.userId,
      role: 'owner',
    });
    for (let edition = 0; edition <= last; edition += 1) {
      await insert('collection_edition', {
        collection_id: id,
        edition,
        title: 'Old',
        operation_id: edition === 0 ? null : randomUUID(),
      });
    }
  }
  for (const version of VERSIONS) {
    const digest = sha(version.body);
    await insert('collection_document', {
      id: version.documentId,
      collection_id: version.collectionId,
    });
    await insert('document_body', {
      sha256: digest,
      text: version.body,
      utf8_bytes: version.body.length,
    });
    await insert('document_search_chunk', {
      body_sha256: digest,
      chunk_ordinal: 0,
      start_cp: 0,
      end_cp: version.body.length,
      tsv: version.body, // plain lowercase words are their own search vector
    });
    await insert('collection_document_version', {
      collection_id: version.collectionId,
      document_id: version.documentId,
      from_edition: version.from,
      to_edition: version.to,
      version_id: randomUUID(),
      path: version.path,
      title: version.path,
      media_type: 'text/markdown',
      body_sha256: digest,
    });
  }
  await insert('story_configuration_reference', {
    story_id: randomUUID(),
    configuration_revision: 1,
    collection_id: mine,
    edition: 1,
    alias: 'base',
  });
}

function upgraded(): TestDatabase {
  return must(made, 'the upgraded database');
}

test('after migration 0005 every edition reads its texts as before', async () => {
  for (const { collectionId, documentId, from, to, body } of VERSIONS) {
    const last = to === null ? must(LAST_EDITION.get(collectionId)) : to - 1;
    for (const edition of [from, last]) {
      assert.equal(
        await textAt(upgraded().db, refOf(collectionId, edition), documentId),
        body,
      );
    }
  }
});

test('migration 0005 stores a body that two collections shared once in each', async () => {
  const { rows } = await upgraded().admin.query<{ scope_id: string }>(
    `
      SELECT
        scope_id
      FROM
        stored_text
      WHERE
        digest = $1
      ORDER BY
        scope_id
    `,
    [sha(common.body)],
  );
  assert.deepEqual(
    rows.map((row) => row.scope_id),
    [mine, other].sort(),
  );
});

test('migration 0005 indexes the current texts and those of an edition that is in use, and no other', async () => {
  const { rows } = await upgraded().admin.query<{
    text: string;
    chunks: number;
  }>(
    `
      SELECT
        collection_search_text.text,
        (
          SELECT
            count(*)::int
          FROM
            collection_search_chunk
          WHERE
            collection_search_chunk.collection_id = collection_search_text.collection_id
            AND collection_search_chunk.text_id = collection_search_text.text_id
        ) AS chunks
      FROM
        collection_search_text
      WHERE
        collection_search_text.collection_id = $1
      ORDER BY
        collection_search_text.text
    `,
    [mine],
  );
  assert.deepEqual(rows, [
    { text: 'common text', chunks: 1 },
    { text: 'current two', chunks: 1 },
    { text: 'legacy one', chunks: 1 },
  ]);
});

test('DC-52 after migration 0005 a search finds a current text, one of the edition in use and one of an unindexed edition', async () => {
  for (const [edition, query, path] of [
    [3, 'current', 'e.md'],
    [1, 'legacy', 'e.md'],
    [2, 'removed', 'r.md'],
  ] as const) {
    const found = await services.search.searchDocuments(
      upgraded().db,
      refOf(mine, edition),
      { query, mode: 'content', limit: 10, authorize: allow },
    );
    assert.ok(found.kind === 'ok');
    assert.deepEqual(
      found.items.map((item) => item.path),
      [path],
    );
  }
});
