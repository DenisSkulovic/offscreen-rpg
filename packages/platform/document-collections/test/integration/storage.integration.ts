// WVW-10 native gate G02 (T07 part A): storage, 8 MiB, STOR-Q3 corruption and replay, and privileges
// on the delta-chain content store. Requires DB_TEST_ADMIN_URL (disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { createHash, randomUUID } from 'node:crypto';
import { after, before, test } from 'node:test';
import { sql } from 'drizzle-orm';
import { Client } from 'pg';
import { CHAIN_POLICY, CorruptContentError } from '@offscreen/text-versioning';
import type { Db } from '@offscreen/db';
import {
  applyBatch,
  createCollection,
  editDocument,
  getCurrentEdition,
  readDocument,
  type EditResult,
} from '../../src/index.js';
import { writeContents } from '../../src/content/content.js';
import { lockRoot } from '../../src/operations.js';
import { editTrace } from '../fixtures/edit-trace.js';
import { provision, type CollectionsFixture } from '../fixtures/postgres.js';

let fx: CollectionsFixture;
let db: Db;
let admin: Client;
before(async () => {
  fx = await provision();
  db = fx.runtime;
  admin = new Client({ connectionString: fx.superUrl });
  await admin.connect();
});
after(async () => {
  await admin?.end().catch(() => undefined);
  await fx?.cleanup();
});

const alice = { userId: 'alice' };
const op = () => randomUUID();
const sha = (text: string) =>
  createHash('sha256').update(text, 'utf8').digest('hex');

async function newCollection(): Promise<string> {
  const result = await createCollection(db, alice, {
    operationId: op(),
    title: 'Storage',
  });
  assert.equal(result.kind, 'created');
  if (result.kind !== 'created') {
    throw new Error('unreachable');
  }
  return result.collectionId;
}

function committed(result: EditResult) {
  assert.equal(result.kind, 'committed', JSON.stringify(result));
  if (result.kind !== 'committed') {
    throw new Error('unreachable');
  }
  return result;
}

const createDoc = (path: string, body: string) => ({
  kind: 'create',
  path,
  title: path,
  mediaType: 'text/markdown',
  body,
});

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
        await applyBatch(db, alice, {
          collectionId,
          operationId: op(),
          baseEdition: await headOf(collectionId),
          changes: [createDoc(path, text)],
        }),
      );
      const c = made.changed[0]!;
      current = { documentId: c.documentId, versionId: c.versionId, text };
      versions.push({ edition: made.edition, ...current });
      continue;
    }
    if (text === current.text) {
      continue;
    }
    const result = committed(
      await editDocument(db, alice, {
        collectionId,
        operationId: op(),
        documentId: current.documentId,
        expectedVersionId: current.versionId,
        body: text,
      }),
    );
    const c = result.changed[0]!;
    current = { documentId: current.documentId, versionId: c.versionId, text };
    versions.push({ edition: result.edition, ...current });
  }
  return versions;
}

/** The current edition, the base of the next batch. */
async function headOf(collectionId: string): Promise<number> {
  const head = await getCurrentEdition(db, alice, collectionId);
  assert.ok(head.kind === 'ok', JSON.stringify(head));
  return head.edition;
}

async function readAt(collectionId: string, v: Version): Promise<string> {
  const read = await readDocument(db, alice, {
    ref: { collectionId, edition: v.edition },
    documentId: v.documentId,
  });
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
      `edition ${v.edition} is not byte-exact`,
    );
  }
}

const relationSize = async () =>
  Number(
    (await admin.query(`select pg_total_relation_size('collection_content') n`))
      .rows[0].n,
  );

async function sqlCode(
  statement: () => Promise<unknown>,
): Promise<string | undefined> {
  try {
    await statement();
  } catch (error) {
    const cause = (error as { cause?: { code?: string } }).cause;
    return cause?.code ?? (error as { code?: string }).code;
  }
  return undefined;
}

const contentCount = async (collectionId: string) =>
  Number(
    (
      await admin.query(
        'select count(*) n from collection_content where collection_id = $1',
        [collectionId],
      )
    ).rows[0].n,
  );

// ---------------------------------------------------------------- storage

test('storage: the 1,000-revision trace stores in at most 1/20 of its logical bytes and reads back exact', async () => {
  const traceTexts = [...editTrace()].map((r) => r.text);
  assert.equal(traceTexts.length, 1000);

  const collectionId = await newCollection();
  const before1 = await relationSize();
  const versions = await createAndEdit(collectionId, 'notes.md', traceTexts);
  const proposedSize = (await relationSize()) - before1;

  const distinct = new Map(
    versions.map((v) => [sha(v.text), Buffer.byteLength(v.text)]),
  );
  const logical = [...distinct.values()].reduce((a, b) => a + b, 0);
  const rows = (
    await admin.query(
      `select count(*) n, count(*) filter (where encoding = 'zstd-delta') deltas,
              sum(pg_column_size(payload)) payload_bytes, sum(pg_column_size(c.*)) row_bytes
       from collection_content c where collection_id = $1`,
      [collectionId],
    )
  ).rows[0];
  console.log(
    `STORAGE proposed: revisions=${versions.length} logical=${logical} relation_delta=${proposedSize} ` +
      `ratio=${(logical / proposedSize).toFixed(2)}x rows=${rows.n} deltas=${rows.deltas} ` +
      `payload_bytes=${rows.payload_bytes} row_bytes=${rows.row_bytes}`,
  );
  assert.ok(Number(rows.deltas) > 0);
  assert.ok(proposedSize <= logical / 20, `${proposedSize} > ${logical / 20}`);
  await assertAllExact(collectionId, versions);

  // Negative: the same trace as full frames only (maxDependents 0), one transaction per revision.
  const fullId = await newCollection();
  const before2 = await relationSize();
  const fullPolicy = { ...CHAIN_POLICY, maxDependents: 0 };
  let previous: string | undefined;
  for (const v of versions) {
    const digest = sha(v.text);
    const baseDigest = previous;
    await db.transaction(async (tx) => {
      assert.ok(await lockRoot(tx, fullId));
      await writeContents(
        tx,
        fullId,
        [
          baseDigest
            ? { digest, text: v.text, baseDigest }
            : { digest, text: v.text },
        ],
        fullPolicy,
      );
    });
    previous = digest;
  }
  const fullSize = (await relationSize()) - before2;
  const fullRows = (
    await admin.query(
      `select count(*) filter (where encoding = 'zstd-delta') deltas, sum(pg_column_size(payload)) payload_bytes
       from collection_content where collection_id = $1`,
      [fullId],
    )
  ).rows[0];
  console.log(
    `STORAGE full-frame: relation_delta=${fullSize} ratio_vs_logical=${(logical / fullSize).toFixed(2)}x ` +
      `full_over_proposed=${(fullSize / proposedSize).toFixed(1)}x payload_bytes=${fullRows.payload_bytes} ` +
      `payload_full_over_proposed=${(Number(fullRows.payload_bytes) / Number(rows.payload_bytes)).toFixed(1)}x`,
  );
  assert.equal(Number(fullRows.deltas), 0);
  assert.ok(
    fullSize >= 8 * proposedSize,
    `full ${fullSize} < 8 x ${proposedSize}`,
  );
});

// ---------------------------------------------------------------- 8 MiB

/**
 * Prose-like text of about `bytes` bytes: lines of words drawn from the seeded trace vocabulary.
 * (Uniformly random base36 tokens are not prose; a delta of those is about 14% of the full frame
 * at the codec's level, which is a codec observation recorded in the receipt, not this gate.)
 */
function bigText(bytes: number): string {
  const words = [...editTrace(1)][0]!.text.split(/\s+/);
  let state = 0x9e3779b9;
  const next = () => {
    state = (Math.imul(state, 1664525) + 1013904223) >>> 0;
    return state;
  };
  const lines: string[] = [];
  let size = 0;
  while (size < bytes) {
    const line = Array.from(
      { length: 12 },
      () => words[next() % words.length],
    ).join(' ');
    lines.push(line);
    size += line.length + 1;
  }
  return lines.join('\n').slice(0, bytes);
}

test('8 MiB: a 20-edit history reads back exact and the largest delta row stays under 64 KiB', async () => {
  const base = bigText(8 * 1024 * 1024 - 4096); // headroom under the 8 MiB body cap for the edits
  assert.ok(Buffer.byteLength(base) > 8_000_000);
  const texts = [base];
  let text = base;
  for (let i = 1; i <= 20; i += 1) {
    const at = Math.floor((text.length / 21) * i);
    text = `${text.slice(0, at)}edit-${i}-${'x'.repeat(40)}${text.slice(at + 30)}`;
    texts.push(text);
  }
  const collectionId = await newCollection();
  const versions = await createAndEdit(collectionId, 'big.md', texts);
  assert.equal(versions.length, 21);
  await assertAllExact(collectionId, versions);
  const stats = (
    await admin.query(
      `select count(*) filter (where encoding = 'zstd-delta') deltas,
              max(pg_column_size(payload)) filter (where encoding = 'zstd-delta') max_delta,
              max(byte_length) max_len
       from collection_content where collection_id = $1`,
      [collectionId],
    )
  ).rows[0];
  console.log(
    `8MiB: deltas=${stats.deltas} max_delta_payload=${stats.max_delta} max_byte_length=${stats.max_len}`,
  );
  assert.ok(Number(stats.deltas) >= 1);
  assert.ok(Number(stats.max_delta) < 64 * 1024);
});

// ---------------------------------------------------------------- STOR-Q3

const prose = (seed: string) =>
  Array.from(
    { length: 400 },
    (_, i) => `${seed} line ${i} ${sha(`${seed}${i}`).slice(0, 40)}`,
  ).join('\n');

test('STOR-Q3: a flipped base byte fails that version and its dependents; other chains still read', async () => {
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
    await admin.query(
      'select digest, encoding, base_digest from collection_content where collection_id = $1',
      [collectionId],
    )
  ).rows;
  const root = sha(chain[0]!.text);
  assert.equal(
    rows.find((r) => r.digest === root)?.encoding !== 'zstd-delta',
    true,
  );
  assert.ok(
    rows.some((r) => r.encoding === 'zstd-delta' && r.base_digest === root),
    'a dependent delta exists',
  );

  // Dependents are read through their chains, not the derived search text.
  await admin.query(
    'delete from collection_search_text where collection_id = $1 and digest = $2',
    [collectionId, sha(chain[2]!.text)],
  );
  const flipped = await admin.query(
    `update collection_content set payload = set_byte(payload, 3, get_byte(payload, 3) # 255)
     where collection_id = $1 and digest = $2`,
    [collectionId, root],
  );
  assert.equal(flipped.rowCount, 1);

  for (const v of chain.slice(0, 2)) {
    await assert.rejects(readAt(collectionId, v), CorruptContentError);
  }
  await assert.rejects(readAt(collectionId, chain[2]!), CorruptContentError);
  assert.equal(await readAt(collectionId, other[0]!), other[0]!.text);
});

test('STOR-Q3: a delta row with a missing base is refused by the foreign key', async () => {
  const collectionId = await newCollection();
  await createAndEdit(collectionId, 'f.md', [prose('fk')]);
  const insert = (client: Client, base: string) =>
    client.query(
      `insert into collection_content (collection_id, digest, encoding, base_digest, depth, chain_bytes, byte_length, payload)
       values ($1, $2, 'zstd-delta', $3, 1, 1, 1, '\\x00')`,
      [collectionId, sha('orphan'), base],
    );
  await assert.rejects(
    insert(admin, sha('no-such-base')),
    (error: { code?: string }) => error.code === '23503',
  );
  assert.equal(
    (
      await admin.query('select 1 from collection_content where digest = $1', [
        sha('orphan'),
      ])
    ).rowCount,
    0,
  );
});

test('STOR-Q3: replaying the same operation returns the receipt and adds no content rows', async () => {
  const collectionId = await newCollection();
  const [first] = await createAndEdit(collectionId, 'r.md', [prose('replay')]);
  const input = {
    collectionId,
    operationId: op(),
    documentId: first!.documentId,
    expectedVersionId: first!.versionId,
    body: `${first!.text}\nappended`,
  };
  const one = committed(await editDocument(db, alice, input));
  const rowsAfter = await contentCount(collectionId);
  const again = committed(await editDocument(db, alice, input));
  assert.equal(again.replayed, true);
  assert.equal(again.edition, one.edition);
  assert.equal(again.changed[0]?.versionId, one.changed[0]?.versionId);
  assert.equal(await contentCount(collectionId), rowsAfter);
  assert.equal(rowsAfter, 2);
});

test('STOR-Q3: concurrent edits of two documents that share one base both commit and read back exact', async () => {
  const collectionId = await newCollection();
  const shared = prose('shared');
  const made = committed(
    await applyBatch(db, alice, {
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
    `${shared}\nconcurrent edit ${n}`;
  const results = await Promise.all(
    made.changed.map((c, i) =>
      editDocument(db, alice, {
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
    const text = edited(made.changed[i]!, i);
    const read = await readDocument(db, alice, {
      ref: { collectionId, edition: result.edition },
      documentId: made.changed[i]!.documentId,
    });
    assert.ok(read.kind === 'ok' && read.text === text);
  }
  const dependents = Number(
    (
      await admin.query(
        'select count(*) n from collection_content where collection_id = $1 and base_digest = $2',
        [collectionId, sha(shared)],
      )
    ).rows[0].n,
  );
  console.log(`concurrent: dependents of the shared base=${dependents}`);
  assert.equal(await contentCount(collectionId), 3);
});

// ---------------------------------------------------------------- privileges

test('privileges: game_runtime cannot UPDATE or DELETE collection_content or UPDATE collection_search_text', async () => {
  const collectionId = await newCollection();
  await createAndEdit(collectionId, 'p.md', [prose('priv')]);
  for (const statement of [
    sql`update collection_content set depth = 0`,
    sql`delete from collection_content`,
    sql`update collection_search_text set text = 'x'`,
  ]) {
    assert.equal(await sqlCode(() => db.execute(statement)), '42501');
  }
});
