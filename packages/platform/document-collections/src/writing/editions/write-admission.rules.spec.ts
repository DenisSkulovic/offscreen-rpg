import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { PreparedBatch, PreparedChange } from './changes.types.js';
import {
  decideReplay,
  isManagedRootOf,
  refuseFreshWrite,
} from './write-admission.rules.js';

const receipt = {
  digest: 'd1',
  resultKind: 'edition-created',
  resultEdition: 3,
} as const;

test('DC-30 a receipt replays its edition or no-op; another meaning is operation-conflict', () => {
  assert.deepEqual(decideReplay(receipt, 'd1'), { edition: 3 });
  assert.deepEqual(decideReplay({ ...receipt, resultKind: 'no-op' }, 'd1'), {
    result: { kind: 'no-op', replayed: true },
  });
  for (const [stored, digest] of [
    [receipt, 'other'],
    [{ ...receipt, resultEdition: null }, 'd1'],
    [{ ...receipt, resultKind: 'grant-added' as const }, 'd1'],
  ] as const) {
    assert.deepEqual(decideReplay(stored, digest), {
      result: { kind: 'operation-conflict' },
    });
  }
});

const root = {
  id: 'c',
  mode: 'ordinary',
  retiredAt: null,
  managerScopeId: null,
};

test('DC-34 a managed write needs the exact managed root and scope', () => {
  const managed = { ...root, mode: 'managed', managerScopeId: 's1' };
  assert.equal(isManagedRootOf(managed, 's1'), true);
  assert.equal(isManagedRootOf(managed, 's2'), false);
  assert.equal(isManagedRootOf({ ...root, managerScopeId: 's1' }, 's1'), false);
});

const update: PreparedChange = {
  kind: 'update',
  documentId: 'd',
  expectedVersionId: 'v',
};
const batchOf = (
  changes: PreparedChange[],
  extra: Partial<PreparedBatch> = {},
): PreparedBatch => ({
  collectionId: 'c',
  operationId: 'o',
  changes,
  digestInput: {},
  ...extra,
});
const ordinary = { kind: 'ordinary' } as const;
const refused = (
  batch: PreparedBatch,
  role: 'owner' | 'editor' | 'reader' = 'owner',
  retiredAt: string | null = null,
) =>
  refuseFreshWrite(
    { root: { ...root, retiredAt }, role, access: ordinary },
    batch,
  )?.kind;

test('DC-5 DC-6 DC-9 owners and editors of an active collection write; a reader or a retired collection does not', () => {
  const batch = batchOf([update]);
  assert.equal(refused(batch, 'owner'), undefined);
  assert.equal(refused(batch, 'editor'), undefined);
  assert.equal(refused(batch, 'reader'), 'forbidden');
  assert.equal(refused(batch, 'reader', 'then'), 'forbidden');
  assert.equal(refused(batch, 'editor', 'then'), 'retired');
});

test('DC-35 a managed write consults no role and no retirement', () => {
  assert.equal(
    refuseFreshWrite(
      {
        root: { ...root, retiredAt: 'then' },
        role: undefined,
        access: { kind: 'managed', scopeId: 's' },
      },
      batchOf([update]),
    ),
    undefined,
  );
});

test('DC-22 DC-23 only a single update, rename or remove of an existing document may omit the base', () => {
  const create: PreparedChange = {
    kind: 'create',
    path: 'a',
    title: 'T',
    mediaType: 'm',
    labels: [],
    body: { sha256: 's', utf8Bytes: 1, text: 'x' },
  };
  const remove: PreparedChange = {
    kind: 'remove',
    documentId: 'e',
    expectedVersionId: 'v',
  };
  assert.equal(refused(batchOf([remove])), undefined);
  for (const batch of [
    batchOf([create]),
    batchOf([{ kind: 'restore', documentId: 'd' }]),
    batchOf([update, remove]),
    batchOf([update], { title: 'New' }),
    batchOf([]),
  ]) {
    assert.equal(refused(batch), 'invalid-input');
    assert.equal(refused({ ...batch, baseEdition: 0 }), undefined);
  }
});
