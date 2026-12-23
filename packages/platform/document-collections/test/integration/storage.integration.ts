// The delta-chain content store: implementation tests of storage size and chain integrity (no ID),
// and specification tests of body integrity, replay and concurrency (DC-n titles).
// Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { Client } from 'pg';
import { CorruptContentError } from '@offscreen/text-versioning';
import type { Db } from '@offscreen/db';
import {
  type EditResult,
  createDocumentCollectionServices,
} from '../../src/index.js';
import { editTrace } from '../fixtures/edit-trace.js';
import { must } from '../fixtures/must.js';
import { provision, type CollectionsFixture } from '../fixtures/postgres.js';

let fx: CollectionsFixture | undefined;
let db: Db;
let admin: Client;
before(async () => {
  const provisioned = await provision();
  fx = provisioned;
  db = provisioned.runtime;
  admin = new Client({ connectionString: provisioned.superUrl });
  await admin.connect();
});
after(async () => {
  if (fx) {
    await admin.end().catch(() => undefined);
    await fx.cleanup();
  }
});

const alice = { userId: 'alice' };
const op = () => randomUUID();
const sha = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex');

async function newCollection(): Promise<string> {
  const result = await createDocumentCollectionServices().collections.create(
    db,
    alice,
    {
      operationId: op(),
      title: 'Storage',
    },
  );
  assert.equal(result.kind, 'created');
  return result.collectionId;
}

function committed(result: EditResult) {
  assert.equal(result.kind, 'committed', JSON.stringify(result));
  return result;
}

const createDoc = (path: string, body: string) => ({
  kind: 'create',
  path,
  title: path,
  mediaType: 'text/markdown',
  body,
});

/** Aggregate columns of the content-table queries below; pg returns counts and sums as strings. */
interface ContentTotals {
  readonly n: string;
  readonly deltas: string;
  readonly payload_bytes: string;
  readonly row_bytes: string;
  readonly max_delta: string;
  readonly max_len: string;
}

interface Version {
  readonly edition: number;
  readonly documentId: string;
  readonly versionId: string;
  readonly text: string;
}

/** Creates one document, then edits it through each successive text; returns every committed version. */
async function createAndEdit(
  collectionId: string,
  path: string,
  texts: Iterable<string>,
): Promise<Version[]> {
  const versions: Version[] = [];
  let current:
    { documentId: string; versionId: string; text: string } | undefined;
  for (const text of texts) {
    if (!current) {
      const made = committed(
        await createDocumentCollectionServices().writing.applyBatch(db, alice, {
          collectionId,
          operationId: op(),
          baseEdition: await headOf(collectionId),
          changes: [createDoc(path, text)],
        }),
      );
      const c = must(made.changed[0]);
      current = { documentId: c.documentId, versionId: c.versionId, text };
      versions.push({ edition: made.edition, ...current });
      continue;
    }
    if (text === current.text) {
      continue;
    }
    const result = committed(
      await createDocumentCollectionServices().writing.editDocument(db, alice, {
        collectionId,
        operationId: op(),
        documentId: current.documentId,
        expectedVersionId: current.versionId,
        body: text,
      }),
    );
    const c = must(result.changed[0]);
    current = { documentId: current.documentId, versionId: c.versionId, text };
    versions.push({ edition: result.edition, ...current });
  }
  return versions;
}

/** The current edition, the base of the next batch. */
async function headOf(collectionId: string): Promise<number> {
  const head =
    await createDocumentCollectionServices().members.getCurrentEdition(
      db,
      alice,
      collectionId,
    );
  assert.ok(head.kind === 'ok', JSON.stringify(head));
  return head.edition;
}

async function readAt(collectionId: string, v: Version): Promise<string> {
  const read = await createDocumentCollectionServices().members.readDocument(
    db,
    alice,
    {
      ref: { collectionId, edition: v.edition },
      documentId: v.documentId,
    },
  );
  assert.ok(read.kind === 'ok', JSON.stringify(read));
  return read.text;
}

async function assertAllExact(
  collectionId: string,
  versions: readonly Version[],
) {
  for (const v of versions) {
    assert.ok(
      (await readAt(collectionId, v)) === v.text,
      `edition ${String(v.edition)} is not byte-exact`,
    );
  }
}

const relationSize = async () =>
  Number(
    must(
      (
        await admin.query<{ n: string }>(
          `select pg_total_relation_size('stored_text') n`,
        )
      ).rows[0],
    ).n,
  );

const contentCount = async (collectionId: string) =>
  Number(
    must(
      (
        await admin.query<{ n: string }>(
          'select count(*) n from stored_text where scope_id = $1',
          [collectionId],
        )
      ).rows[0],
    ).n,
  );

// ---------------------------------------------------------------- storage

test('storage: a 100-revision trace stores in at most 1/8 of its logical bytes and reads back exact', async () => {
  const traceTexts = [...editTrace(100)].map((r) => r.text);
  assert.equal(traceTexts.length, 100);

  const collectionId = await newCollection();
  const before1 = await relationSize();
  const versions = await createAndEdit(collectionId, 'notes.md', traceTexts);
  const proposedSize = (await relationSize()) - before1;

  const distinct = new Map(
    versions.map((v) => [sha(v.text), Buffer.byteLength(v.text)]),
  );
  const logical = [...distinct.values()].reduce((a, b) => a + b, 0);
  const rows = must(
    (
      await admin.query<ContentTotals>(
        `select count(*) n, count(*) filter (where encoding = 'zstd-delta') deltas,
              sum(pg_column_size(payload)) payload_bytes, sum(pg_column_size(c.*)) row_bytes
       from stored_text c where scope_id = $1`,
        [collectionId],
      )
    ).rows[0],
  );
  console.log(
    `STORAGE proposed: revisions=${String(versions.length)} logical=${String(logical)} relation_delta=${String(proposedSize)} ` +
      `ratio=${(logical / proposedSize).toFixed(2)}x rows=${rows.n} deltas=${rows.deltas} ` +
      `payload_bytes=${rows.payload_bytes} row_bytes=${rows.row_bytes}`,
  );
  assert.ok(Number(rows.deltas) > 0);
  assert.ok(
    proposedSize <= logical / 8,
    `${String(proposedSize)} > ${String(logical / 8)}`,
  );
  await assertAllExact(collectionId, versions);
});

// ---------------------------------------------------------------- chain integrity

const prose = (seed: string) =>
  Array.from(
    { length: 400 },
    (_, i) =>
      `${seed} line ${String(i)} ${sha(`${seed}${String(i)}`).slice(0, 40)}`,
  ).join('\n');

test('DC-76 a flipped base byte fails that version and its dependents with CorruptContentError; other chains still read', async () => {
  const collectionId = await newCollection();
  const a0 = prose('alpha');
  const chain = await createAndEdit(collectionId, 'a.md', [
    a0,
    a0.replace('alpha line 7 ', 'alpha line 7 EDIT1 '),
    a0
      .replace('alpha line 7 ', 'alpha line 7 EDIT2 ')
      .replace('alpha line 90 ', 'alpha line 90 EDIT3 '),
  ]);
  const other = await createAndEdit(collectionId, 'b.md', [prose('beta')]);
  const rows = (
    await admin.query<{
      id: string;
      digest: string;
      encoding: string;
      base_id: string | null;
    }>(
      'select id, digest, encoding, base_id from stored_text where scope_id = $1',
      [collectionId],
    )
  ).rows;
  const root = sha(must(chain[0]).text);
  const rootRow = must(rows.find((r) => r.digest === root));
  assert.notEqual(rootRow.encoding, 'zstd-delta');
  assert.ok(
    rows.some((r) => r.encoding === 'zstd-delta' && r.base_id === rootRow.id),
    'a dependent delta exists',
  );

  // Dependents are read through their chains, not the derived search text.
  await admin.query(
    'delete from collection_search_text where collection_id = $1 and text_id = (select id from stored_text where scope_id = $1 and digest = $2)',
    [collectionId, sha(must(chain[2]).text)],
  );
  // Only a superuser with the store's guard triggers off can damage a stored frame.
  await admin.query('set session_replication_role = replica');
  const flipped = await admin.query(
    `update stored_text set payload = set_byte(payload, 3, get_byte(payload, 3) # 255)
     where scope_id = $1 and digest = $2`,
    [collectionId, root],
  );
  await admin.query('set session_replication_role = origin');
  assert.equal(flipped.rowCount, 1);

  for (const v of chain.slice(0, 2)) {
    await assert.rejects(readAt(collectionId, v), CorruptContentError);
  }
  await assert.rejects(
    readAt(collectionId, must(chain[2])),
    CorruptContentError,
  );
  const otherFirst = must(other[0]);
  assert.equal(await readAt(collectionId, otherFirst), otherFirst.text);
});

test('DC-23 DC-75 concurrent edits of two documents sharing one stored body both commit and read back exact', async () => {
  const collectionId = await newCollection();
  const shared = prose('shared');
  const made = committed(
    await createDocumentCollectionServices().writing.applyBatch(db, alice, {
      collectionId,
      operationId: op(),
      baseEdition: await headOf(collectionId),
      changes: [createDoc('one.md', shared), createDoc('two.md', shared)],
    }),
  );
  assert.equal(made.changed.length, 2);
  assert.equal(
    await contentCount(collectionId),
    1,
    'the shared body is one content row',
  );
  const edited = (c: (typeof made.changed)[number], n: number) =>
    `${shared}\nconcurrent edit ${String(n)}`;
  const results = await Promise.all(
    made.changed.map((c, i) =>
      createDocumentCollectionServices().writing.editDocument(db, alice, {
        collectionId,
        operationId: op(),
        documentId: c.documentId,
        expectedVersionId: c.versionId,
        body: edited(c, i),
      }),
    ),
  );
  const done = results.map(committed);
  for (const [i, result] of done.entries()) {
    const change = must(made.changed[i]);
    const text = edited(change, i);
    const read = await createDocumentCollectionServices().members.readDocument(
      db,
      alice,
      {
        ref: { collectionId, edition: result.edition },
        documentId: change.documentId,
      },
    );
    assert.ok(read.kind === 'ok' && read.text === text);
  }
  const dependents = Number(
    must(
      (
        await admin.query<{ n: string }>(
          'select count(*) n from stored_text where scope_id = $1 and base_id = (select id from stored_text where scope_id = $1 and digest = $2 and base_id is null)',
          [collectionId, sha(shared)],
        )
      ).rows[0],
    ).n,
  );
  console.log(
    `concurrent: dependents of the shared base=${String(dependents)}`,
  );
  assert.equal(await contentCount(collectionId), 3);
});

test('DC-67 the same body in two collections is stored once per collection; an identical body in a later commit of one collection reuses its live text', async () => {
  const body = prose('scoped');
  const [one, two] = [await newCollection(), await newCollection()];
  for (const id of [one, two]) {
    committed(
      await createDocumentCollectionServices().writing.applyBatch(db, alice, {
        collectionId: id,
        operationId: op(),
        baseEdition: await headOf(id),
        changes: [createDoc('a.md', body)],
      }),
    );
  }
  const scopes = async () =>
    (
      await admin.query<{ scope_id: string }>(
        'select scope_id from stored_text where digest = $1 and scope_id = any($2)',
        [sha(body), [one, two]],
      )
    ).rows.map((row) => row.scope_id);
  assert.deepEqual((await scopes()).sort(), [one, two].sort());

  committed(
    await createDocumentCollectionServices().writing.applyBatch(db, alice, {
      collectionId: one,
      operationId: op(),
      baseEdition: await headOf(one),
      changes: [createDoc('b.md', body)],
    }),
  );
  assert.equal((await scopes()).length, 2, 'the later commit stored nothing');
  const versions = await admin.query<{ body_text_id: string }>(
    'select distinct body_text_id from collection_document_version where collection_id = $1',
    [one],
  );
  assert.equal(versions.rowCount, 1, 'both versions name the one live text');
});

test('DC-94 a document whose body chain reaches the deepest depth the store admits reads back exact at every edition', async () => {
  const collectionId = await newCollection();
  const base = prose('deep');
  const versions = await createAndEdit(
    collectionId,
    'deep.md',
    Array.from({ length: 40 }, (_, i) => `${base}\nrevision ${String(i)}\n`),
  );
  const deepest = must(
    (
      await admin.query<{ depth: number }>(
        'select max(depth)::int depth from stored_text where scope_id = $1',
        [collectionId],
      )
    ).rows[0],
  ).depth;
  assert.equal(deepest, 32);
  await assertAllExact(collectionId, versions);
});
