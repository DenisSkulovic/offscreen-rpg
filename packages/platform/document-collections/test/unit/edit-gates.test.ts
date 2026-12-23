// Specification: an edition write decides on the locked root, the member's fresh role, the
// operation receipt and the base edition before it stores anything (DC-67, DC-68, DC-69). A
// statement beyond the facts a case names, a write included, is refused by the stub.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { lockedRoot, membership } from '../fixtures/statements.js';
import { prepareBatch } from '../../src/writing/editions/batch.rules.js';
import type { EditAccess } from '../../src/writing/editions/edit.types.js';
import { createDocumentCollectionServices } from '../../src/document-collections.module.js';

const COLLECTION = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const OPERATION = '4f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';
const actor = { userId: 'alice' };
const { writing: editionCommits } = createDocumentCollectionServices();

/** What the edit finds, in the order it asks; a fact left out must not be asked for. */
interface World {
  root: {
    mode: string;
    retiredAt: string | null;
    managerScopeId: string | null;
  } | null;
  role?: string | null;
  receipt?: {
    digest: string;
    resultKind: string;
    resultEdition: number | null;
  } | null;
  head?: number;
}

const found = <T>(
  fact: T | null | undefined,
  read: (rows: T[]) => ExpectedStatement,
): ExpectedStatement[] =>
  fact === undefined ? [] : [read(fact === null ? [] : [fact])];

const world = (w: World) =>
  scriptedDatabase([
    lockedRoot(
      COLLECTION,
      w.root === null ? [] : [{ id: COLLECTION, ...w.root }],
    ),
    ...found(w.role, ([role]) => membership(COLLECTION, 'alice', role)),
    ...found(w.receipt, (rows) => ({
      statement: 'from "collection_operation"',
      values: [COLLECTION, OPERATION],
      answer: rows,
    })),
    ...found(w.head, ([edition]) => ({
      statement: 'select max("edition") from "collection_edition"',
      values: [COLLECTION],
      answer: [{ edition }],
    })),
  ]);

const ordinary = { mode: 'ordinary', retiredAt: null, managerScopeId: null };

function batchOf(changes: unknown[], baseEdition: number | null) {
  const prepared = prepareBatch({
    collectionId: COLLECTION,
    operationId: OPERATION,
    ...(baseEdition === null ? {} : { baseEdition }),
    changes,
  });
  assert.equal(prepared.kind, 'ok');
  return prepared.batch;
}

const create = {
  kind: 'create',
  path: 'a.md',
  title: 'A',
  mediaType: 'text/markdown',
  body: 'a',
};

async function run(
  w: World,
  changes: unknown[] = [create],
  baseEdition: number | null = 0,
  digest = 'd1',
  access?: EditAccess,
) {
  const { db } = world(w);
  const batch = batchOf(changes, baseEdition);
  return db.transaction((tx) =>
    editionCommits.commit(tx, actor, { batch, digest, access }),
  );
}

test('DC-24: a collection that is absent, managed or without the member reads as not-available alike', async () => {
  for (const w of [
    { root: null },
    { root: { ...ordinary, mode: 'managed', managerScopeId: 's' } },
    { root: ordinary, role: null },
  ]) {
    assert.equal((await run(w)).kind, 'not-available');
  }
});

test('DC-24: a managed write needs the exact managed root and scope', async () => {
  const managed = { mode: 'managed', retiredAt: null, managerScopeId: 's1' };
  const access = { kind: 'managed', scopeId: 's2' } as const;
  assert.equal(
    (await run({ root: managed }, [create], 0, 'd', access)).kind,
    'not-available',
  );
  assert.equal(
    (await run({ root: ordinary }, [create], 0, 'd', access)).kind,
    'not-available',
  );
});

test('DC-67: an operation replayed with a different batch conflicts; the same no-op batch replays', async () => {
  const root = ordinary;
  const noop = { digest: 'd1', resultKind: 'no-op', resultEdition: null };
  assert.equal(
    (await run({ root, role: 'owner', receipt: { ...noop, digest: 'other' } }))
      .kind,
    'operation-conflict',
  );
  assert.deepEqual(await run({ root, role: 'owner', receipt: noop }), {
    kind: 'no-op',
    replayed: true,
  });
  for (const receipt of [
    { digest: 'd1', resultKind: 'edition-created', resultEdition: null },
    { digest: 'd1', resultKind: 'something-else', resultEdition: 3 },
  ]) {
    assert.equal(
      (await run({ root, role: 'owner', receipt })).kind,
      'operation-conflict',
    );
  }
});

test('DC-24: a reader cannot edit and a retired collection takes no edit', async () => {
  assert.equal(
    (await run({ root: ordinary, role: 'reader', receipt: null })).kind,
    'forbidden',
  );
  assert.equal(
    (
      await run({
        root: { ...ordinary, retiredAt: '2026-01-01' },
        role: 'editor',
        receipt: null,
      })
    ).kind,
    'retired',
  );
});

test('DC-68: a batch built on an older edition conflicts before any body is stored', async () => {
  const w = { root: ordinary, role: 'editor', receipt: null, head: 4 };
  assert.deepEqual(await run(w, [create], 3), {
    kind: 'conflict',
    reason: 'base-edition',
  });
});

test('DC-68: only a single edit of an existing document may omit the base edition', async () => {
  const result = await run(
    { root: ordinary, role: 'owner', receipt: null },
    [create],
    null,
  );
  assert.equal(result.kind, 'invalid-input');
});
