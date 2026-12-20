// WVW-10 native gate G02: the 0005 migration, indexed text and on-demand search (PROOF G02 "Migration",
// "Indexed text", "On-demand search"). Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { createHash, randomBytes, randomUUID } from 'node:crypto';
import { after, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import {
  CodecBusyError,
  CorruptContentError,
  digestOf,
  encodeFull,
} from '@offscreen/text-versioning';
import type { Db } from '@offscreen/db';
import {
  rankWorkingBodies,
  readDocument,
  requireAdoptableEdition,
  revokeGrant,
  searchDocuments,
  setGrantRole,
  editionFilesystem,
  type SearchItem,
} from '../../src/index.js';
import {
  provision,
  sqlErrorCode,
  type CollectionsFixture,
} from '../fixtures/postgres.js';
import {
  alice,
  commit,
  create,
  commitMany,
  newCollection,
  refOf,
  runGrep,
} from '../fixtures/search.js';
import { must } from '../fixtures/must.js';

let fx: CollectionsFixture | undefined;
let db: Db;
let provisioned: Promise<CollectionsFixture> | undefined;
/** The shared fixture is provisioned lazily: the migration case needs the instance's roles first. */
async function main(): Promise<Db> {
  provisioned ??= provision();
  fx = await provisioned;
  db = fx.runtime;
  return db;
}
after(async () => {
  await fx?.cleanup();
});

const allow = (): Promise<void> => Promise.resolve();
const sha = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex');
const op = () => randomUUID();

const rowsOf = async <T extends Record<string, unknown>>(
  query: ReturnType<typeof sql>,
) => (await db.execute<T>(query)).rows;
const count = async (query: ReturnType<typeof sql>) =>
  Number((await rowsOf<{ n: string }>(query))[0]?.n);
const indexedDigests = async (collectionId: string) =>
  new Set(
    (
      await rowsOf<{ digest: string }>(
        sql`select t.digest from collection_search_text s join stored_text t on t.scope_id = s.collection_id and t.id = s.text_id where s.collection_id = ${collectionId}`,
      )
    ).map((row) => row.digest),
  );
const indexedMode = async (collectionId: string, edition: number) =>
  (
    await rowsOf<{ mode: string }>(
      sql`select mode from collection_indexed_edition where collection_id = ${collectionId} and edition = ${edition}`,
    )
  )[0]?.mode;
const adopt = (collectionId: string, edition: number) =>
  db.transaction((tx) =>
    requireAdoptableEdition(tx, alice, { collectionId, edition }),
  );
const paths = (items: readonly SearchItem[]) =>
  items.map((item) => item.path).sort();
const search = (
  collectionId: string,
  edition: number,
  query: string,
  extra = {},
) =>
  searchDocuments(db, refOf(collectionId, edition), {
    query,
    mode: 'content',
    limit: 100,
    authorize: allow,
    ...extra,
  });
const update = (versionId: string, documentId: string, body: string) => ({
  kind: 'update',
  documentId,
  expectedVersionId: versionId,
  body,
});

// ---------------------------------------------------------------- Migration

test(
  'migration 0005 migrates bodies, pins, shared bodies and chunks of a populated 0004 database',
  { todo: 'TP-05 copies collection_content into the text store' },
  async () => {
    const old = await provision({ stopAfter: '0004_stories' });
    const seed = new Client({ connectionString: old.superUrl });
    try {
      const alphaCollectionId = randomUUID();
      const charlieCollectionId = randomUUID();
      const docs = {
        a1: randomUUID(),
        a2: randomUUID(),
        a3: randomUUID(),
        a4: randomUUID(),
        c1: randomUUID(),
      };
      const bodies = {
        b1: 'legacyterm alpha one',
        b2: 'currentterm alpha two',
        bs: 'sharedterm common text',
        b3: 'currentterm gamma three',
        b4: 'unreferenced orphanterm',
      };
      const versions = {
        a1v1: randomUUID(),
        a1v2: randomUUID(),
        a2v1: randomUUID(),
        a3v1: randomUUID(),
        a4v1: randomUUID(),
        c1v1: randomUUID(),
      };
      await seed.connect();
      await seed.query("set session_replication_role = 'replica'");
      for (const [id, name] of [
        [alphaCollectionId, 'A'],
        [charlieCollectionId, 'C'],
      ] as const) {
        await seed.query(
          `insert into document_collection (id, creator_user_id, creation_operation_id, creation_digest, mode)
         values ($1, 'alice', $2, repeat('0', 64), 'ordinary')`,
          [id, randomUUID()],
        );
        await seed.query(
          `insert into collection_grant (collection_id, user_id, role) values ($1, 'alice', 'owner')`,
          [id],
        );
        const last = id === alphaCollectionId ? 3 : 1;
        for (let edition = 0; edition <= last; edition += 1) {
          await seed.query(
            `insert into collection_edition (collection_id, edition, title, operation_id) values ($1, $2, $3, $4)`,
            [id, edition, name, edition === 0 ? null : randomUUID()],
          );
        }
      }
      for (const [id, collectionId] of [
        [docs.a1, alphaCollectionId],
        [docs.a2, alphaCollectionId],
        [docs.a3, alphaCollectionId],
        [docs.a4, alphaCollectionId],
        [docs.c1, charlieCollectionId],
      ] as const) {
        await seed.query(
          `insert into collection_document (id, collection_id) values ($1, $2)`,
          [id, collectionId],
        );
      }
      for (const text of Object.values(bodies)) {
        await seed.query(
          `insert into document_body (sha256, text, utf8_bytes) values ($1, $2, $3)`,
          [sha(text), text, Buffer.byteLength(text)],
        );
        await seed.query(
          `insert into document_search_chunk (body_sha256, chunk_ordinal, start_cp, end_cp, tsv)
         values ($1, 0, 0, $2, to_tsvector('simple', $3))`,
          [sha(text), text.length, text],
        );
      }
      const version = (
        collectionId: string,
        documentId: string,
        from: number,
        to: number | null,
        versionId: string,
        path: string,
        body: string,
      ) =>
        seed.query(
          `insert into collection_document_version
           (collection_id, document_id, from_edition, to_edition, version_id, path, title, media_type, body_sha256)
         values ($1, $2, $3, $4, $5, $6, $6, 'text/markdown', $7)`,
          [collectionId, documentId, from, to, versionId, path, sha(body)],
        );
      await version(
        alphaCollectionId,
        docs.a1,
        1,
        2,
        versions.a1v1,
        'one.md',
        bodies.b1,
      );
      await version(
        alphaCollectionId,
        docs.a1,
        2,
        null,
        versions.a1v2,
        'one.md',
        bodies.b2,
      );
      await version(
        alphaCollectionId,
        docs.a2,
        1,
        null,
        versions.a2v1,
        'shared.md',
        bodies.bs,
      );
      await version(
        alphaCollectionId,
        docs.a3,
        3,
        null,
        versions.a3v1,
        'three.md',
        bodies.b3,
      );
      await version(
        alphaCollectionId,
        docs.a4,
        2,
        3,
        versions.a4v1,
        'gone.md',
        bodies.b4,
      );
      await version(
        charlieCollectionId,
        docs.c1,
        1,
        null,
        versions.c1v1,
        'shared.md',
        bodies.bs,
      );
      // A Story configuration reference to the historical edition 1 of A (OD-W10-1 carries it as eager).
      await seed.query(
        `insert into story_configuration_reference (story_id, configuration_revision, collection_id, edition, alias)
       values ($1, 1, $2, 1, 'base')`,
        [randomUUID(), alphaCollectionId],
      );
      await seed.end();

      await old.applyRemaining();
      db = old.runtime;

      assert.deepEqual(
        await rowsOf(
          sql`select collection_id, edition, mode from collection_indexed_edition order by 1, 2`,
        ),
        [{ collection_id: alphaCollectionId, edition: 1, mode: 'eager' }],
      );
      assert.deepEqual(
        [...(await indexedDigests(alphaCollectionId))].sort(),
        [bodies.b1, bodies.b2, bodies.bs, bodies.b3].map(sha).sort(),
        'edition 1 (pinned) and the open versions are indexed; the orphan body is not',
      );
      assert.deepEqual(
        [...(await indexedDigests(charlieCollectionId))],
        [sha(bodies.bs)],
      );
      assert.equal(
        await count(
          sql`select count(*) n from collection_search_chunk where collection_id = ${alphaCollectionId}`,
        ),
        4,
        'chunks follow the indexed texts',
      );
      assert.equal(
        await count(
          sql`select count(*) n from stored_text where digest = ${sha(bodies.bs)}`,
        ),
        2,
      );
      for (const id of [alphaCollectionId, charlieCollectionId]) {
        assert.equal(
          await count(
            sql`select count(*) n from stored_text where scope_id = ${id} and digest = ${sha(bodies.bs)}`,
          ),
          1,
          'the shared body exists once per collection',
        );
      }
      assert.deepEqual(
        await rowsOf(
          sql`select to_regclass('document_body') as a, to_regclass('document_search_chunk') as b`,
        ),
        [{ a: null, b: null }],
      );

      // Every version of every document reads byte-exact.
      const expected: [string, number, string, string][] = [
        [alphaCollectionId, 1, docs.a1, bodies.b1],
        [alphaCollectionId, 2, docs.a1, bodies.b2],
        [alphaCollectionId, 3, docs.a1, bodies.b2],
        [alphaCollectionId, 1, docs.a2, bodies.bs],
        [alphaCollectionId, 3, docs.a2, bodies.bs],
        [alphaCollectionId, 3, docs.a3, bodies.b3],
        [alphaCollectionId, 2, docs.a4, bodies.b4],
        [charlieCollectionId, 1, docs.c1, bodies.bs],
      ];
      for (const [collectionId, edition, documentId, text] of expected) {
        const read = await readDocument(db, alice, {
          ref: refOf(collectionId, edition),
          documentId,
        });
        assert.ok(read.kind === 'ok', JSON.stringify(read));
        assert.equal(read.text, text);
      }
      // Search over the current edition returns the same items as before; historical editions too.
      const head = await search(alphaCollectionId, 3, 'currentterm');
      assert.ok(head.kind === 'ok' && head.incomplete === undefined);
      assert.deepEqual(paths(head.items), ['one.md', 'three.md']);
      const pinned = await search(alphaCollectionId, 1, 'legacyterm');
      assert.ok(pinned.kind === 'ok');
      assert.deepEqual(paths(pinned.items), ['one.md']);
      const orphan = await search(alphaCollectionId, 2, 'orphanterm');
      assert.ok(orphan.kind === 'ok');
      assert.deepEqual(
        paths(orphan.items),
        ['gone.md'],
        'an unindexed historical edition searches on demand',
      );
      const shared = await search(charlieCollectionId, 1, 'sharedterm');
      assert.ok(shared.kind === 'ok');
      assert.deepEqual(paths(shared.items), ['shared.md']);
    } finally {
      await seed.end().catch(() => undefined);
      await old.cleanup();
    }
  },
);

// ---------------------------------------------------------------- Indexed text

test('an edit indexes the new digest and prunes the old one', async () => {
  await main();
  const id = await newCollection(db, 'idx-edit');
  const first = await commit(db, id, [create('a.md', 'edit one text')]);
  assert.deepEqual(
    [...(await indexedDigests(id))],
    [digestOf('edit one text')],
  );
  const { documentId, versionId } = must(first.changed[0]);
  await commit(db, id, [update(versionId, documentId, 'edit two text')]);
  assert.deepEqual(
    [...(await indexedDigests(id))],
    [digestOf('edit two text')],
  );
  assert.equal(
    await count(
      sql`select count(*) n from stored_text where scope_id = ${id} and digest = ${digestOf('edit one text')}`,
    ),
    1,
    'the pruned text keeps its stored text',
  );
});

test('adopting an older edition indexes its digests and a later edit does not prune them; adopting the head indexes nothing', async () => {
  await main();
  const id = await newCollection(db, 'idx-adopt');
  const first = await commit(db, id, [create('a.md', 'adopt one text')]);
  const second = await commit(db, id, [
    update(
      must(first.changed[0]).versionId,
      must(first.changed[0]).documentId,
      'adopt two text',
    ),
  ]);
  assert.equal(await indexedMode(id, 1), undefined);
  assert.deepEqual(
    [...(await indexedDigests(id))],
    [digestOf('adopt two text')],
  );

  const adopted = await adopt(id, 1);
  assert.ok(adopted.kind === 'ok');
  assert.deepEqual(adopted.pin, { collectionId: id, edition: 1 });
  assert.equal(await indexedMode(id, 1), 'eager');
  assert.deepEqual(
    [...(await indexedDigests(id))].sort(),
    [digestOf('adopt one text'), digestOf('adopt two text')].sort(),
  );

  await commit(db, id, [
    update(
      must(second.changed[0]).versionId,
      must(second.changed[0]).documentId,
      'adopt three text',
    ),
  ]);
  assert.deepEqual(
    [...(await indexedDigests(id))].sort(),
    [digestOf('adopt one text'), digestOf('adopt three text')].sort(),
    'the adopted edition keeps its text; the unadopted closed one is pruned',
  );

  const before = await indexedDigests(id);
  assert.equal((await adopt(id, 3)).kind, 'ok');
  assert.deepEqual(
    await indexedDigests(id),
    before,
    'adopting the head edition inserts no search text',
  );
  assert.equal(
    await adopt(id, 1).then((r) => r.kind),
    'ok',
    'a repeated adoption is idempotent',
  );
  assert.deepEqual(await indexedDigests(id), before);

  // A REPEATABLE READ snapshot could predate a concurrent prune and pin `eager` falsely.
  await assert.rejects(
    db.transaction(
      (tx) =>
        requireAdoptableEdition(tx, alice, { collectionId: id, edition: 2 }),
      {
        isolationLevel: 'repeatable read',
      },
    ),
    /READ COMMITTED/,
  );
  assert.equal(
    await indexedMode(id, 2),
    undefined,
    'the refused adoption pins nothing',
  );
});

test('restoring an unindexed version indexes it', async () => {
  await main();
  const id = await newCollection(db, 'idx-restore');
  const made = await commit(db, id, [create('r.md', 'restore me text')]);
  const { documentId, versionId } = must(made.changed[0]);
  await commit(db, id, [
    { kind: 'remove', documentId, expectedVersionId: versionId },
  ]);
  assert.equal((await indexedDigests(id)).size, 0, 'removal prunes the text');
  await commit(db, id, [{ kind: 'restore', documentId }]);
  assert.deepEqual(
    [...(await indexedDigests(id))],
    [digestOf('restore me text')],
  );
  const found = await search(id, 3, 'restore');
  assert.ok(found.kind === 'ok');
  assert.deepEqual(paths(found.items), ['r.md']);
});

/** Random base64 lines: compresses to about 75%, so its zstd frame is over the 1 MiB admission threshold. */
const randomText = (bytes: number) =>
  randomBytes(Math.ceil((bytes * 3) / 4))
    .toString('base64')
    .slice(0, bytes)
    .replace(/(.{76})/g, '$1\n');

/** More than 68 concurrent large codec jobs, refilled until stopped; resolves once admission has refused some. */
async function saturateCodec(): Promise<() => Promise<void>> {
  const payload = randomText(1_500_000);
  let stop = false;
  let refused = 0;
  // The workers end by themselves, so a case that never stops them cannot hang the run.
  const expires = Date.now() + 30_000;
  const workers = Array.from({ length: 200 }, async () => {
    while (!stop && Date.now() < expires) {
      try {
        await encodeFull(payload);
      } catch (error) {
        if (!(error instanceof CodecBusyError)) {
          throw error;
        }
        refused += 1;
        await new Promise((resolve) => setImmediate(resolve));
      }
    }
  });
  const halt = async () => {
    stop = true;
    await Promise.all(workers);
  };
  const deadline = Date.now() + 10_000;
  while (refused < 20) {
    if (Date.now() >= deadline) {
      await halt();
      assert.fail('the codec admission never saturated');
    }
    await new Promise((resolve) => setTimeout(resolve, 5));
  }
  return halt;
}

test('DC-81 a CodecBusyError while indexing an adopted edition rolls back the caller transaction', async () => {
  await main();
  const id = await newCollection(db, 'idx-busy');
  const big = randomText(2 * 1024 * 1024);
  const made = await commit(db, id, [create('big.md', big)]);
  await commit(db, id, [
    update(
      must(made.changed[0]).versionId,
      must(made.changed[0]).documentId,
      'tiny head',
    ),
  ]);
  const frame = must(
    (
      await rowsOf<{ encoding: string; payload_bytes: number }>(
        sql`select encoding, octet_length(payload) payload_bytes from stored_text where scope_id = ${id} and digest = ${digestOf(big)}`,
      )
    )[0],
  );
  assert.equal(frame.encoding, 'zstd');
  assert.ok(
    frame.payload_bytes > 1_048_576,
    'the decode of the historical body needs a codec permit',
  );
  assert.equal((await indexedDigests(id)).has(digestOf(big)), false);

  const marker = `marker-${randomUUID()}`;
  const stopSaturating = await saturateCodec();
  let failure: unknown;
  try {
    await db.transaction(async (tx) => {
      // The caller's own earlier write in the same transaction (a Stories configuration, in production).
      await tx.execute(
        sql`insert into collection_grant (collection_id, user_id, role) values (${id}, ${marker}, 'reader')`,
      );
      await requireAdoptableEdition(tx, alice, {
        collectionId: id,
        edition: 1,
      });
    });
  } catch (error) {
    failure = error;
  }
  try {
    // An exact read of the same historical body is busy too: not missing, corrupt or empty.
    await assert.rejects(
      readDocument(db, alice, {
        ref: refOf(id, 1),
        documentId: must(made.changed[0]).documentId,
      }),
      CodecBusyError,
    );
  } finally {
    await stopSaturating();
  }
  assert.ok(
    failure instanceof CodecBusyError,
    `expected CodecBusyError, got ${String(failure)}`,
  );
  assert.equal(
    await count(
      sql`select count(*) n from collection_grant where collection_id = ${id} and user_id = ${marker}`,
    ),
    0,
    'nothing the caller wrote earlier in the transaction persists',
  );
  assert.equal(await indexedMode(id, 1), undefined);
  assert.equal((await indexedDigests(id)).has(digestOf(big)), false);

  // Positive control: without saturation the same adoption succeeds and indexes the body.
  assert.equal((await adopt(id, 1)).kind, 'ok');
  assert.equal(await indexedMode(id, 1), 'eager');
  assert.ok((await indexedDigests(id)).has(digestOf(big)));
});

const MIB = 1024 * 1024;
/** A compressible body of exactly `bytes` ASCII bytes, unique per `seed`. */
const bulkBody = (seed: string, bytes: number, tail = '') => {
  const unit = `seed ${seed} the quick brown fox jumps over the lazy dog 0123456789\n`;
  const head = unit
    .repeat(Math.ceil(bytes / unit.length))
    .slice(0, bytes - tail.length);
  return head + tail;
};

test('DC-52 DC-78 DC-89 DC-90 an edition over 64 MiB of unindexed text is searched on demand and grep and search say incomplete', async () => {
  await main();
  const id = await newCollection(db, 'idx-ondemand');
  const bodies: string[] = [];
  const created: { documentId: string; versionId: string }[] = [];
  for (let i = 1; i <= 9; i += 1) {
    const body = bulkBody(
      `doc${String(i)}`,
      7.5 * MIB,
      i === 1 ? '\nzyxhistorical\n' : '',
    );
    bodies.push(body);
    created.push(
      must(
        (await commit(db, id, [create(`d${String(i)}.md`, body)])).changed[0],
      ),
    );
  }
  assert.equal(created.length, 9);
  await commit(
    db,
    id,
    created.map((c, i) =>
      update(c.versionId, c.documentId, `tiny ${String(i + 1)}`),
    ),
  );
  const before = await indexedDigests(id);
  for (const body of bodies) {
    assert.equal(before.has(digestOf(body)), false);
  }

  const adopted = await adopt(id, 9);
  assert.equal(adopted.kind, 'ok');
  assert.equal(await indexedMode(id, 9), 'on-demand');
  assert.deepEqual(
    await indexedDigests(id),
    before,
    'adoption of an on-demand edition indexes nothing',
  );
  assert.equal(
    await count(
      sql`select count(*) n from collection_search_text where collection_id = ${id} and text like '%zyxhistorical%'`,
    ),
    0,
  );

  // The historical-only term is still found through the on-demand paths (path d1.md is in the 64 MiB prefix).
  const ranked = await search(id, 9, 'zyxhistorical', {
    statementTimeoutMs: 120_000,
  });
  assert.ok(ranked.kind === 'ok');
  assert.deepEqual(paths(ranked.items), ['d1.md']);
  assert.equal(
    ranked.incomplete,
    true,
    '9 x 7.5 MiB exceeds the 64 MiB working bound',
  );
  const grep = await runGrep(db, refOf(id, 9), {
    pattern: 'zyxhistorical',
    path: '',
    caseSensitive: true,
    deadlineAt: performance.now() + 120_000,
  });
  assert.deepEqual(
    grep.results.map((r) => r.path),
    ['d1.md'],
  );
  assert.equal(grep.incomplete, 'scan-bytes');
});

// ---------------------------------------------------------------- Retry and consistency

test('DC-74 a grant revoked between the snapshot and the grant FOR SHARE fails 40001 once; the retry refuses', async () => {
  await main();
  const id = await newCollection(db, 'retry');
  await commit(db, id, [create('a.md', 'retry body text')]);
  const added = await setGrantRole(db, alice, {
    collectionId: id,
    operationId: op(),
    userId: 'bob',
    role: 'reader',
  });
  assert.equal(added.kind, 'grant-added');

  class Refused extends Error {}
  const attempts: (string | undefined)[] = [];
  const authorizeBob = async (
    tx: Parameters<Parameters<Db['transaction']>[0]>[0],
  ) => {
    await tx.execute(sql`select 1`); // takes the snapshot
    const attempt = attempts.length;
    attempts.push(undefined);
    if (attempt === 0) {
      const revoked = await revokeGrant(db, alice, {
        collectionId: id,
        operationId: op(),
        userId: 'bob',
      });
      assert.equal(revoked.kind, 'grant-revoked');
    }
    try {
      const { rows } = await tx.execute(
        sql`select 1 from collection_grant where collection_id = ${id} and user_id = 'bob' for share`,
      );
      if (rows.length === 0) {
        throw new Refused('not available');
      }
    } catch (error) {
      attempts[attempt] = sqlErrorCode(error);
      throw error;
    }
  };
  await assert.rejects(
    search(id, 1, 'retry', { authorize: authorizeBob }),
    Refused,
  );
  assert.deepEqual(
    attempts,
    ['40001', undefined],
    'first attempt 40001, retry reaches the refusal',
  );

  // The same rule holds for the provider's read transactions.
  await setGrantRole(db, alice, {
    collectionId: id,
    operationId: op(),
    userId: 'bob',
    role: 'reader',
  });
  attempts.length = 0;
  const fs = editionFilesystem({
    db,
    edition: refOf(id, 1),
    authorize: authorizeBob,
  });
  await assert.rejects(fs.readFile('/a.md'), Refused);
  assert.deepEqual(attempts, ['40001', undefined]);
});

test('DC-77 a concurrent edit that commits and prunes does not change the old head results of an open snapshot', async () => {
  await main();
  const id = await newCollection(db, 'consist');
  const made = await commit(
    db,
    id,
    [1, 2, 3, 4, 5].map((i) =>
      create(
        `c${String(i)}.md`,
        `oldmatch line ${String(i)}\nfiller ${String(i)}\n`,
      ),
    ),
  );
  const head = made.edition;
  const oldDigests = [1, 2, 3, 4, 5].map((i) =>
    digestOf(`oldmatch line ${String(i)}\nfiller ${String(i)}\n`),
  );
  const expectedPaths = [1, 2, 3, 4, 5].map((i) => `c${String(i)}.md`);

  let release!: () => void;
  const gate = new Promise<void>((resolve) => (release = resolve));
  let entered = 0;
  const authorizeThenWait = async (
    tx: Parameters<Parameters<Db['transaction']>[0]>[0],
  ) => {
    await tx.execute(sql`select 1`); // snapshot of the old head
    entered += 1;
    await gate;
  };
  const ranked = search(id, head, 'oldmatch', { authorize: authorizeThenWait });
  const grep = runGrep(
    db,
    refOf(id, head),
    { pattern: 'oldmatch', path: '', caseSensitive: true, pageSize: 2 },
    authorizeThenWait,
  );
  while (entered < 2) {
    await new Promise((resolve) => setTimeout(resolve, 5));
  }

  const next = await commit(
    db,
    id,
    made.changed.map((c, i) =>
      update(c.versionId, c.documentId, `newmatch line ${String(i + 1)}\n`),
    ),
  );
  assert.equal(next.edition, head + 1);
  const live = await indexedDigests(id);
  for (const digest of oldDigests) {
    assert.equal(live.has(digest), false, 'the old head text was pruned');
  }
  release();

  const [rankedResult, grepResult] = await Promise.all([ranked, grep]);
  assert.ok(rankedResult.kind === 'ok');
  assert.equal(rankedResult.incomplete, undefined);
  assert.deepEqual(paths(rankedResult.items), expectedPaths);
  assert.equal(grepResult.incomplete, undefined);
  assert.deepEqual(grepResult.results.map((r) => r.path).sort(), expectedPaths);
});

// ---------------------------------------------------------------- On-demand search

test('DC-52 DC-78 DC-90 grep and ranked search over a non-indexed historical edition find a historical-only term; bounded grep returns the deterministic prefix', async () => {
  await main();
  const id = await newCollection(db, 'ondemand');
  const made = await commit(
    db,
    id,
    [1, 2, 3, 4, 5, 6].map((i) =>
      create(
        `p${String(i)}.md`,
        bulkBody(
          `p${String(i)}`,
          400_000,
          i === 1 || i === 5 ? '\nhistonlyterm\n' : '',
        ),
      ),
    ),
  );
  await commit(
    db,
    id,
    made.changed.map((c) => update(c.versionId, c.documentId, 'now tiny')),
  );
  assert.equal(await indexedMode(id, 1), undefined);
  assert.equal(
    await count(
      sql`select count(*) n from collection_search_text where collection_id = ${id} and text like '%histonlyterm%'`,
    ),
    0,
    'negative: the historical term is not in the index',
  );

  const ranked = await search(id, 1, 'histonlyterm');
  assert.ok(ranked.kind === 'ok');
  assert.deepEqual(paths(ranked.items), ['p1.md', 'p5.md']);
  assert.equal(ranked.incomplete, undefined);

  const grep = await runGrep(db, refOf(id, 1), {
    pattern: 'histonlyterm',
    path: '',
    caseSensitive: true,
  });
  assert.deepEqual(grep.results.map((r) => r.path).sort(), ['p1.md', 'p5.md']);
  assert.equal(grep.incomplete, undefined);

  const bounded = await runGrep(db, refOf(id, 1), {
    pattern: 'histonlyterm',
    path: '',
    caseSensitive: true,
    maxScanBytes: MIB,
    deadlineAt: performance.now() + 60_000,
  });
  assert.equal(bounded.incomplete, 'scan-bytes');
  assert.deepEqual(
    bounded.results.map((r) => r.path),
    ['p1.md'],
    'two 400,000-byte bodies fit in 1 MiB; the third and p5 are never reached',
  );
  assert.equal(
    await count(
      sql`select count(*) n from collection_search_text where collection_id = ${id} and text like '%histonlyterm%'`,
    ),
    0,
    'the searches wrote no index',
  );
});

test('DC-52 DC-59 DC-76 indexed, on-demand and working ranking give the same score and line; a corrupt stored body fails', async () => {
  await main();
  const id = await newCollection(db, 'ondemand-parity');
  // Several chunks, CRLF and astral text; the term is in a later chunk. a.md and b.md share
  // one digest.
  const body = `${'🚀 é line\r\n'.repeat(1000)}the dragon sleeps\r\nend`;
  const made = await commit(db, id, [
    create('a.md', body),
    create('b.md', body),
    create('c.md', 'no match'),
  ]);
  const view = (items: readonly SearchItem[]) =>
    items.map((i) => [i.path, i.score, i.line]);
  const indexed = await search(id, made.edition, 'Dragon');
  assert.ok(indexed.kind === 'ok' && indexed.incomplete === undefined);
  await commit(
    db,
    id,
    made.changed.map((c) => update(c.versionId, c.documentId, 'now tiny')),
  );
  assert.equal(await indexedMode(id, made.edition), undefined);
  const onDemand = await search(id, made.edition, 'Dragon');
  assert.ok(onDemand.kind === 'ok' && onDemand.incomplete === undefined);
  assert.deepEqual(view(onDemand.items), view(indexed.items));
  assert.deepEqual(
    indexed.items.map((i) => [i.path, i.line]),
    [
      ['a.md', 1001],
      ['b.md', 1001],
    ],
  );
  const working = await db.transaction((tx) =>
    rankWorkingBodies(tx, [{ id: 'w', text: body }], 'Dragon'),
  );
  assert.ok(working.kind === 'ok');
  assert.deepEqual(
    working.ranked.map((r) => [r.score, r.line]),
    [[must(indexed.items[0]).score, 1001]],
  );

  // A corrupt historical body fails the on-demand search; it is never a complete miss.
  const admin = new Client({ connectionString: must(fx).superUrl });
  await admin.connect();
  try {
    // Only a superuser with the store's guard triggers off can damage a stored frame.
    await admin.query('set session_replication_role = replica');
    await admin.query(
      `update stored_text set payload = set_byte(payload, 3, get_byte(payload, 3) # 255)
       where scope_id = $1 and digest = $2`,
      [id, sha(body)],
    );
  } finally {
    await admin.end();
  }
  await assert.rejects(
    search(id, made.edition, 'Dragon'),
    (error: unknown) => error instanceof CorruptContentError,
  );
});

test('DC-78 DC-89 ranked search over a historical edition of more than 500 documents is incomplete', async () => {
  await main();
  const id = await newCollection(db, 'ondemand-many');
  const docsOf = Array.from({ length: 501 }, (_, i) => ({
    path: `m${String(i).padStart(3, '0')}.md`,
    body: `needleword document ${String(i)}`,
  }));
  await commitMany(db, id, docsOf);
  const edition = must(
    (
      await rowsOf<{ n: number }>(
        sql`select max(edition) n from collection_edition where collection_id = ${id}`,
      )
    )[0],
  ).n;
  await commit(db, id, [create('later.md', 'moves the head')]);
  assert.equal(await indexedMode(id, edition), undefined);
  const result = await search(id, edition, 'needleword', { limit: 100 });
  assert.ok(result.kind === 'ok');
  assert.equal(result.incomplete, true);
  assert.equal(result.items.length, 100);
  assert.deepEqual(
    result.items.map((item) => item.path),
    docsOf.slice(0, 100).map((d) => d.path),
    'the first page is the path-ordered prefix; every page repeats incomplete',
  );
  assert.ok(result.nextCursor !== undefined);
  const next = await search(id, edition, 'needleword', {
    limit: 100,
    cursor: result.nextCursor,
  });
  assert.ok(next.kind === 'ok');
  assert.equal(next.incomplete, true);
});
