// Specification test of migration 0027 (the text store cutover) on a real PostgreSQL. The fixture module
// provisions the throwaway roles and databases, the legacy seed and the per-case clones.
import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import type pg from 'pg';
import { createDatabase, readDatabaseConfig, type Db } from '@offscreen/db';
import { calculateDigest } from '@offscreen/text-versioning';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  historyCopy,
  NEW_ONLY,
  SEPARATOR,
  broken,
  clone,
  dataCases,
  legacy,
  messages,
  must,
  migrate,
  provision,
  scalar,
  teardown,
  withClient,
  when,
  type Clone,
  type Row,
  type Seed,
} from './text-store-fixture';

const textStore = createTextStore();

let seed: Seed;
before(async () => {
  seed = await provision();
});
after(teardown);

// ----- the migration on legacy data ---------------------------------------------------------

interface Migrated {
  readonly target: Clone;
  readonly db: Db;
  readonly close: () => Promise<void>;
  readonly createdAt: Map<string, string>;
}
let migrated: Migrated;

test('0027 migrates legacy data: every text reads back exactly, in its own scope', async () => {
  const target = await clone('main');
  const createdAt = new Map<string, string>();
  await withClient(target.superUrl, async (client) => {
    const rows = await client.query<{ id: string; created_at: string }>(
      'SELECT id, created_at::text FROM story_text',
    );
    for (const row of rows.rows) {
      createdAt.set(row.id, row.created_at);
    }
  });
  await migrate(target, historyCopy('cutover-0026', {}));
  const opened = createDatabase(
    readDatabaseConfig({ DATABASE_URL: target.runtimeUrl, DB_POOL_MAX: '4' }),
    () => undefined,
  );
  migrated = { target, db: opened.db, close: () => opened.close(), createdAt };

  const stories = [seed.s1, seed.s2, seed.erasedWithTexts, seed.erasedByBoth];
  for (const story of stories) {
    const reads = await textStore.readTexts(
      opened.db,
      story.id,
      story.texts.map((t) => t.id),
    );
    for (const [index, read] of reads.entries()) {
      const source = story.texts[index];
      assert.ok(source);
      assert.equal(read.id, source.id, 'the same id');
      if (source.erasedAt === null) {
        assert.equal(read.state, 'present', source.id);
        assert.equal(read.text, source.frame.text);
        assert.equal(calculateDigest(read.text ?? ''), source.frame.digest);
      } else {
        assert.equal(read.state, 'erased', source.id);
      }
    }
    // The text is not readable under another scope.
    const wrong = await textStore.readTexts(opened.db, seed.c1, [
      story.texts[0]?.id ?? '',
    ]);
    assert.equal(wrong[0]?.state, 'missing');
  }

  // Each collection body, by digest within its collection scope.
  const rows = await scalarRows(
    target.superUrl,
    'SELECT scope_id, id, digest, base_id IS NOT NULL AS delta FROM stored_text WHERE scope_id = ANY($1)',
    [[seed.c1, seed.c2]],
  );
  assert.equal(rows.length, seed.contents.length);
  for (const content of seed.contents) {
    const row = rows.find(
      (r) =>
        r.scope_id === content.collection && r.digest === content.frame.digest,
    );
    assert.ok(row, 'every collection body has a text');
    const [read] = await textStore.readTexts(opened.db, content.collection, [
      String(row.id),
    ]);
    assert.equal(read?.state, 'present');
    assert.equal(read.text, content.frame.text);
    assert.equal(row.delta, content.frame.base !== undefined);
  }

  // Text ids of story_text kept their created_at, to the microsecond.
  const after = await scalarRows(
    target.superUrl,
    'SELECT id, created_at::text AS created_at FROM stored_text WHERE id = ANY($1)',
    [[...createdAt.keys()]],
  );
  assert.equal(after.length, createdAt.size);
  for (const row of after) {
    assert.equal(row.created_at, createdAt.get(String(row.id)));
  }
});

async function scalarRows(url: string, text: string, params: unknown[] = []) {
  return withClient(
    url,
    async (client) => (await client.query<Row>(text, params)).rows,
  );
}

test('0027 keeps every reference resolvable in its own scope, under composite keys', async () => {
  const url = migrated.target.superUrl;
  const unresolved = await scalar(
    url,
    `SELECT (
       (SELECT count(*) FROM story_passage r LEFT JOIN stored_text t ON t.scope_id = r.story_id AND t.id = r.text_id WHERE t.id IS NULL)
     + (SELECT count(*) FROM story_model_call r LEFT JOIN stored_text t ON t.scope_id = r.story_id AND t.id = r.input_text_id WHERE t.id IS NULL)
     + (SELECT count(*) FROM story_model_call r WHERE r.result_text_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stored_text t WHERE t.scope_id = r.story_id AND t.id = r.result_text_id))
     + (SELECT count(*) FROM story_tool_call r WHERE r.result_text_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stored_text t WHERE t.scope_id = r.story_id AND t.id = r.result_text_id))
     + (SELECT count(*) FROM story_workspace_revision r WHERE r.text_id IS NOT NULL AND NOT EXISTS (SELECT 1 FROM stored_text t WHERE t.scope_id = r.story_id AND t.id = r.text_id))
     + (SELECT count(*) FROM collection_document_version r LEFT JOIN stored_text t ON t.scope_id = r.collection_id AND t.id = r.body_text_id WHERE t.id IS NULL)
     + (SELECT count(*) FROM story_attempt a LEFT JOIN story_step s ON s.story_id = a.story_id AND s.id = a.step_id WHERE s.id IS NULL)
     )::text AS v`,
  );
  assert.equal(unresolved, '0');
  const keys = await scalarRows(
    url,
    `SELECT conname, convalidated FROM pg_constraint WHERE conname = ANY($1) AND contype = 'f'`,
    [NEW_ONLY],
  );
  assert.equal(
    keys.length,
    NEW_ONLY.length,
    'the composite foreign keys exist',
  );
  assert.ok(keys.every((k) => k.convalidated === true));
  const dropped = await scalar(
    url,
    `SELECT count(*)::text AS v FROM pg_constraint WHERE conname IN
       ('story_attempt_step_id_fkey', 'story_model_call_input_text_id_fkey', 'story_passage_text_id_fkey', 'collection_document_version_body_sha256_fkey')`,
  );
  assert.equal(dropped, '0', 'the single-column keys are gone');
  // A Story Play row of another story cannot name this story's text.
  await assert.rejects(
    withClient(url, (client) =>
      client.query(
        `UPDATE story_passage SET text_id = $1 WHERE story_id = $2 AND number = 1`,
        [seed.s2.texts[0]?.id, seed.s1.id],
      ),
    ),
    /story_passage_story_id_text_id_fkey/,
  );
});

test('0027 erases the scope of every erased story, including one that never had a text', async () => {
  const url = migrated.target.superUrl;
  for (const [story, at] of seed.erasedAt) {
    const row = (
      await scalarRows(
        url,
        `SELECT erased_at = $2::timestamptz AS same FROM text_scope WHERE id = $1`,
        [story, at],
      )
    )[0];
    assert.equal(row?.same, true, `scope of ${story} erased at ${at}`);
  }
  // The earliest evidence wins: the cancellation of 7 predates the tombstones of 8.
  assert.equal(
    seed.erasedByBoth.texts.every((t) => t.erasedAt === when(8)),
    true,
  );
  const noTexts = await scalar(
    url,
    `SELECT count(*)::text AS v FROM stored_text WHERE scope_id = '${seed.erasedByCancel.id}'`,
  );
  assert.equal(noTexts, '0');
  const live = await scalar(
    url,
    `SELECT count(*)::text AS v FROM text_scope WHERE id IN ('${seed.s1.id}', '${seed.s2.id}', '${seed.c1}', '${seed.c2}') AND erased_at IS NOT NULL`,
  );
  assert.equal(live, '0', 'live scopes stay live');
  for (const story of [seed.erasedWithTexts, seed.erasedByBoth]) {
    const reads = await textStore.readTexts(
      migrated.db,
      story.id,
      story.texts.map((t) => t.id),
    );
    assert.ok(reads.every((r) => r.state === 'erased'));
    const kept = await scalarRows(
      migrated.target.superUrl,
      'SELECT id, depth, chain_bytes, encoding FROM stored_text WHERE scope_id = $1',
      [story.id],
    );
    for (const text of story.texts) {
      const row = kept.find((r) => r.id === text.id);
      assert.equal(row?.depth, text.frame.depth, 'a tombstone keeps its depth');
      assert.equal(row.chain_bytes, text.frame.chainBytes);
      assert.equal(row.encoding, text.frame.encoding);
    }
  }
});

test('0027 shares one text per body of a collection and keeps search rows', async () => {
  const url = migrated.target.superUrl;
  const sharing = await scalarRows(
    url,
    `SELECT body_text_id FROM collection_document_version WHERE collection_id = $1 ORDER BY document_id`,
    [seed.c1],
  );
  const shared = seed.versions.filter((v) => v.collection === seed.c1);
  assert.equal(shared.length, sharing.length);
  const byDigest = new Map<string, Set<string>>();
  for (const row of await scalarRows(
    url,
    `SELECT v.document_id, v.body_text_id, t.digest FROM collection_document_version v
       JOIN stored_text t ON t.scope_id = v.collection_id AND t.id = v.body_text_id
      WHERE v.collection_id = $1`,
    [seed.c1],
  )) {
    const set = byDigest.get(String(row.digest)) ?? new Set<string>();
    set.add(String(row.body_text_id));
    byDigest.set(String(row.digest), set);
  }
  for (const set of byDigest.values()) {
    assert.equal(set.size, 1, 'versions with one body share one text id');
  }
  const twoVersions = shared.filter(
    (v) => v.digest === shared[0]?.digest,
  ).length;
  assert.equal(twoVersions, 2, 'the seed shares one body by two versions');
  // The same body in two collections is two texts.
  const sameDigest = await scalar(
    url,
    `SELECT count(DISTINCT id)::text AS v FROM stored_text WHERE digest = '${must(seed.contents[1]).frame.digest}'`,
  );
  assert.equal(sameDigest, '2');
  // Search rows: counts as seeded, each pointing at a text of its collection with its own digest.
  assert.equal(
    await scalar(url, 'SELECT count(*)::text AS v FROM collection_search_text'),
    '3',
  );
  assert.equal(
    await scalar(
      url,
      'SELECT count(*)::text AS v FROM collection_search_chunk',
    ),
    '6',
  );
  const mismatched = await scalar(
    url,
    `SELECT count(*)::text AS v FROM collection_search_text s
       LEFT JOIN stored_text t ON t.scope_id = s.collection_id AND t.id = s.text_id
      WHERE t.id IS NULL OR t.digest <> encode(sha256(convert_to(s.text, 'UTF8')), 'hex')`,
  );
  assert.equal(mismatched, '0');
  assert.equal(
    await scalar(
      url,
      `SELECT count(*)::text AS v FROM collection_search_chunk k
        JOIN collection_search_text s ON s.collection_id = k.collection_id AND s.text_id = k.text_id`,
    ),
    '6',
  );
});

test('0027 removes the old tables, the digest columns and the helper tables', async () => {
  const url = migrated.target.superUrl;
  const left = await scalar(
    url,
    `SELECT count(*)::text AS v FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
      WHERE n.nspname = 'public' AND (c.relname IN ('story_text', 'collection_content') OR c.relname LIKE 'tp_cutover_%')`,
  );
  assert.equal(left, '0');
  const columns = await scalar(
    url,
    `SELECT count(*)::text AS v FROM information_schema.columns WHERE table_schema = 'public'
      AND ((table_name = 'collection_document_version' AND column_name = 'body_sha256')
        OR (table_name IN ('collection_search_text', 'collection_search_chunk') AND column_name = 'digest'))`,
  );
  assert.equal(columns, '0');
  assert.equal(
    await scalar(
      url,
      'SELECT count(*)::text AS v FROM drizzle.__drizzle_migrations',
    ),
    '28',
  );
});

test('erasing a migrated multilevel chain tombstones every level and keeps its depth', async () => {
  const story = seed.s1;
  const before = await scalarRows(
    migrated.target.superUrl,
    'SELECT id, depth, chain_bytes FROM stored_text WHERE scope_id = $1',
    [story.id],
  );
  assert.equal(Math.max(...before.map((r) => Number(r.depth))), 32);
  await migrated.db.transaction((tx) => textStore.eraseScope(tx, story.id));
  const reads = await textStore.readTexts(
    migrated.db,
    story.id,
    story.texts.map((t) => t.id),
  );
  assert.ok(reads.every((r) => r.state === 'erased'));
  const afterRows = await scalarRows(
    migrated.target.superUrl,
    'SELECT id, depth, chain_bytes, payload IS NULL AS gone, base_id IS NULL AS unbased FROM stored_text WHERE scope_id = $1',
    [story.id],
  );
  assert.equal(afterRows.length, before.length);
  for (const row of afterRows) {
    const was = before.find((r) => r.id === row.id);
    assert.equal(row.depth, was?.depth);
    assert.equal(row.chain_bytes, was?.chain_bytes);
    assert.equal(row.gone, true);
    assert.equal(row.unbased, true);
  }
  await migrated.close();
});

// ----- aborts: nothing changes ----------------------------------------------------------------

interface Snapshot {
  readonly counts: Row;
  readonly columns: string;
  readonly checksums: string;
}

async function snapshot(target: Clone): Promise<Snapshot> {
  return withClient(target.superUrl, async (client) => {
    const counts = await client.query<Row>(
      `SELECT
         (SELECT count(*) FROM story_text)::int AS story_text,
         (SELECT count(*) FROM collection_content)::int AS collection_content,
         (SELECT count(*) FROM story_attempt)::int AS story_attempt,
         (SELECT count(*) FROM story_passage)::int AS story_passage,
         (SELECT count(*) FROM story_model_call)::int AS story_model_call,
         (SELECT count(*) FROM story_tool_call)::int AS story_tool_call,
         (SELECT count(*) FROM story_workspace_revision)::int AS story_workspace_revision,
         (SELECT count(*) FROM collection_document_version)::int AS versions,
         (SELECT count(*) FROM collection_search_text)::int AS search_text,
         (SELECT count(*) FROM collection_search_chunk)::int AS search_chunk,
         (SELECT count(*) FROM stored_text)::int AS stored_text,
         (SELECT count(*) FROM text_scope)::int AS text_scope,
         (SELECT count(*) FROM drizzle.__drizzle_migrations)::int AS ledger,
         (SELECT count(*) FROM pg_class WHERE relname LIKE 'tp_cutover_%')::int AS helpers,
         (SELECT count(*) FROM pg_constraint WHERE conname = ANY($1))::int AS new_keys`,
      [NEW_ONLY],
    );
    const columns = await client.query<{ v: string }>(
      `SELECT string_agg(table_name || '.' || column_name || ':' || is_nullable, ',' ORDER BY table_name, column_name) AS v
         FROM information_schema.columns WHERE table_schema = 'public'`,
    );
    const checksums = await client.query<{ v: string }>(
      `SELECT (SELECT md5(coalesce(string_agg(t::text, ',' ORDER BY t.id), '')) FROM story_text t)
         || (SELECT md5(coalesce(string_agg(c::text, ',' ORDER BY c.collection_id, c.digest), '')) FROM collection_content c) AS v`,
    );
    return {
      counts: counts.rows[0] ?? {},
      columns: columns.rows[0]?.v ?? '',
      checksums: checksums.rows[0]?.v ?? '',
    };
  });
}

/** Applies a migration folder that must fail with `expected`, and shows that nothing at all changed. */
async function aborts(
  name: string,
  violate: ((client: pg.Client) => Promise<void>) | undefined,
  folder: string,
  expected: RegExp,
) {
  const target = await clone(name);
  if (violate) {
    await legacy(target, violate);
  }
  const before = await snapshot(target);
  assert.equal(before.counts.stored_text, 0);
  assert.equal(before.counts.ledger, 27, 'history up to 0026 is recorded');
  await assert.rejects(migrate(target, folder), (error: unknown) => {
    assert.match(messages(error), expected);
    return true;
  });
  assert.deepEqual(
    await snapshot(target),
    before,
    'the failed run changed nothing',
  );
}

// Stop cases of step 4.
// Stop cases of step 6.
// Stop cases of steps 4 and 6 and the data-seeded assertion cases of step 7.
for (const c of dataCases(() => seed)) {
  test(`abort: ${c.check}`, async () => {
    await aborts(
      c.name,
      c.violate,
      historyCopy('cutover-0026', {}),
      c.expected,
    );
  });
}

// Assertion families 7a to 7f. A correct copy never fails them, so each case is either a legacy row only an
// old defect could have written (7b, 7c orphans, 7d, 7f: they pass every stop check) or a copy of 0027 with
// one step corrupted exactly where that family guards (7a, 7c counts, 7e).
const STEP_6 = '-- Step 6: backfill';

test('abort 7a: the text count of a scope differs', async () => {
  await aborts(
    '7a-count',
    undefined,
    broken(
      '7a-count',
      STEP_6,
      `DELETE FROM "stored_text" WHERE id = (SELECT t.id FROM "stored_text" t WHERE t.scope_id = '${seed.c1}' AND NOT EXISTS (SELECT 1 FROM "stored_text" d WHERE d.base_id = t.id) LIMIT 1);\n${STEP_6}`,
    ),
    /aborted: \d+ scopes differ in text count/,
  );
});

test('abort 7a: a story text differs from its source', async () => {
  await aborts(
    '7a-story',
    undefined,
    broken(
      '7a-story',
      'SELECT "id", "story_id", "digest", "byte_length", "encoding",',
      'SELECT "id", "story_id", "digest", "byte_length" + 1, "encoding",',
    ),
    /aborted: \d+ story texts differ from their source/,
  );
});

test('abort 7a: a collection text differs from its source', async () => {
  await aborts(
    '7a-collection',
    undefined,
    broken(
      '7a-collection',
      'c.digest, c.byte_length, c.encoding, b.text_id',
      'c.digest, c.byte_length + 1, c.encoding, b.text_id',
    ),
    /aborted: \d+ collection texts differ from their source/,
  );
});

test('abort 7c: a search row count changes', async () => {
  await aborts(
    '7c-count',
    undefined,
    broken(
      '7c-count',
      STEP_6,
      `DELETE FROM "collection_search_chunk" WHERE ctid = (SELECT ctid FROM "collection_search_chunk" LIMIT 1);\n${STEP_6}`,
    ),
    /aborted: 1 collections changed their version or search row count/,
  );
});

test('abort 7e: an erased story lacks an erased scope', async () => {
  const marking =
    'UPDATE "text_scope" sc SET "erased_at" = e.erased_at FROM "tp_cutover_erasure" e WHERE sc.id = e.story_id AND sc.erased_at IS NULL;';
  await aborts(
    '7e-scope',
    undefined,
    broken('7e-scope', marking, 'SELECT 1;'),
    /aborted: \d+ erased stories lack an erased scope/,
  );
});

test('abort 7e: a live text lies in an erased scope', async () => {
  const marking =
    'UPDATE "text_scope" sc SET "erased_at" = e.erased_at FROM "tp_cutover_erasure" e WHERE sc.id = e.story_id AND sc.erased_at IS NULL;';
  await aborts(
    '7e-live',
    undefined,
    broken(
      '7e-live',
      marking,
      `${marking}\nUPDATE "text_scope" SET "erased_at" = now() WHERE id = '${seed.s2.id}';`,
    ),
    /aborted: 1 live texts lie in erased scopes/,
  );
});

// Step 9: the composite keys and the old single-column keys coexist when the run fails after it.
test('abort after step 9: both key sets exist at the failure, and the rollback is complete', async () => {
  const lastOfStep9 =
    'CREATE INDEX "collection_document_version_body_text_idx" ON "collection_document_version" USING btree ("collection_id","body_text_id");--> statement-breakpoint';
  const probe = `DO $$
BEGIN
	RAISE EXCEPTION 'injected after step 9: new keys %, old keys %',
		(SELECT count(*) FROM pg_constraint WHERE conname = ANY(ARRAY['story_attempt_story_id_step_id_fkey', 'story_passage_story_id_text_id_fkey', 'collection_document_version_collection_id_body_text_id_fkey'])),
		(SELECT count(*) FROM pg_constraint WHERE conname = ANY(ARRAY['story_attempt_step_id_fkey', 'story_passage_text_id_fkey', 'collection_document_version_body_sha256_fkey']));
END
$$;${SEPARATOR}`;
  await aborts(
    'step9',
    undefined,
    broken('step9', lastOfStep9, `${lastOfStep9}\n${probe}`),
    /injected after step 9: new keys 3, old keys 3/,
  );
});
