// Specification: an edition write decides on the locked root, the member's fresh role, the
// operation receipt and the base edition before it stores anything (DC-67, DC-68, DC-69).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase, type Statement } from '@offscreen/db/testing';
import { prepareBatch } from '../../src/documents/changes.js';
import { commitEdit, type EditAccess } from '../../src/documents/edit.js';

const COLLECTION = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const OPERATION = '4f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';
const actor = { userId: 'alice' };

interface World {
  root?: {
    mode: string;
    retiredAt: string | null;
    managerScopeId: string | null;
  };
  role?: string;
  receipt?: {
    digest: string;
    resultKind: string;
    resultEdition: number | null;
  };
  head?: number;
}

const has = (s: Statement, part: string) => s.text.includes(part);

function world(w: World) {
  return scriptedDatabase((s) => {
    if (has(s, 'for update')) {
      return w.root === undefined ? [] : [{ id: COLLECTION, ...w.root }];
    }
    if (has(s, 'from "collection_grant"')) {
      return w.role === undefined ? [] : [{ role: w.role }];
    }
    if (has(s, 'from "collection_operation"')) {
      return w.receipt === undefined ? [] : [w.receipt];
    }
    if (has(s, 'max(')) {
      return [{ edition: w.head ?? 0 }];
    }
    return [];
  });
}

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
  return db.transaction((tx) => commitEdit(tx, actor, batch, digest, access));
}

test('DC-24: a collection that is absent, managed or without the member reads as not-available alike', async () => {
  for (const w of [
    {},
    {
      root: { ...ordinary, mode: 'managed', managerScopeId: 's' },
      role: 'owner',
    },
    { root: ordinary },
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
    (await run({ root: ordinary, role: 'reader' })).kind,
    'forbidden',
  );
  assert.equal(
    (
      await run({
        root: { ...ordinary, retiredAt: '2026-01-01' },
        role: 'editor',
      })
    ).kind,
    'retired',
  );
});

test('DC-68: a batch built on an older edition conflicts before any body is stored', async () => {
  const w = { root: ordinary, role: 'editor', head: 4 };
  assert.deepEqual(await run(w, [create], 3), {
    kind: 'conflict',
    reason: 'base-edition',
  });
});

test('DC-68: only a single edit of an existing document may omit the base edition', async () => {
  const result = await run({ root: ordinary, role: 'owner' }, [create], null);
  assert.equal(result.kind, 'invalid-input');
});
