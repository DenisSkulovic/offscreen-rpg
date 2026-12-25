import { expect, test, vi } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import {
  admission,
  COLLECTION,
  committed,
  creation,
  editRecord,
  GONE,
  headRead,
  headReads,
  makeBatch,
  makeRename,
  NOTE,
  opened,
  OPERATION,
  readBack,
  threeChanges,
  threeChangesUpTo,
  titleRead,
  UNKNOWN,
} from '../../../test/fixtures/edits.js';
import {
  lockedRoot,
  membership,
  ordinaryRoot,
  receiptRead,
  writtenTables,
} from '../../../test/fixtures/statements.js';
import { makeTextService } from '../../../test/fixtures/text-service.js';
import { CollectionLockRepository } from '../../operations/collection-lock.repository.js';
import { canonicalDigest } from '../../operations/operation-digest.rules.js';
import { OperationReceiptRepository } from '../../operations/operation-receipt.repository.js';
import { prepareBatch } from './batch.rules.js';
import { EditionWriteRepository } from './edition-write.repository.js';
import { EditionWritingService } from './edition-writing.service.js';

const alice = { userId: 'alice' };

/** The digest under which Alice's batch is recorded. */
function digestOf(batch: Record<string, unknown>): string {
  const prepared = prepareBatch(batch);
  expect.assert(prepared.kind === 'ok');
  return canonicalDigest('edit-batch', alice, prepared.batch.digestInput);
}

function setup(given: readonly ExpectedStatement[] = []) {
  const editionWritingService = new EditionWritingService(
    new CollectionLockRepository(),
    new OperationReceiptRepository(),
    new EditionWriteRepository(),
    makeTextService(),
  );
  const { db, queries, statements } = scriptedDatabase(given);
  return {
    editionWritingService,
    db,
    queries,
    statements,
    applyBatch: (changes?: object) =>
      editionWritingService.applyBatch(db, alice, makeBatch(changes)),
  };
}

test.each([
  { root: 'missing', given: [lockedRoot(COLLECTION, [])] },
  { root: 'managed', given: [ordinaryRoot(COLLECTION, { mode: 'managed' })] },
  {
    root: 'of others',
    given: [
      ordinaryRoot(COLLECTION),
      membership(COLLECTION, 'alice', undefined),
    ],
  },
])(
  'DC-35 DC-73 an edit of a collection that is $root is not available, and no receipt is read',
  async ({ given }) => {
    const { applyBatch } = setup(given);

    const result = await applyBatch();

    expect(result).toStrictEqual({ kind: 'not_available' });
  },
);

test.each([
  { root: 'missing', given: lockedRoot(COLLECTION, []) },
  { root: 'ordinary', given: ordinaryRoot(COLLECTION) },
  {
    root: 'of another scope',
    given: ordinaryRoot(COLLECTION, { mode: 'managed', managerScopeId: 's1' }),
  },
])(
  'DC-34 DC-73 a managed write to a collection that is $root is not available, and no grant is read',
  async ({ given }) => {
    const { editionWritingService, db } = setup([given]);
    const prepared = prepareBatch(makeBatch());
    expect.assert(prepared.kind === 'ok');

    const result = await db.transaction((tx) =>
      editionWritingService.commit(tx, alice, {
        batch: prepared.batch,
        digest: 'd',
        access: { kind: 'managed', scopeId: 's2' },
      }),
    );

    expect(result).toStrictEqual({ kind: 'not_available' });
  },
);

test.each([
  { state: 'read by a Reader', root: {}, role: 'reader', kind: 'forbidden' },
  {
    state: 'retired',
    root: { retiredAt: 'then' },
    role: 'editor',
    kind: 'retired',
  },
])(
  'DC-5 DC-6 DC-9 an edit of a collection that is $state is $kind and writes nothing',
  async ({ root, role, kind }) => {
    const { applyBatch, queries } = setup([
      ordinaryRoot(COLLECTION, root),
      membership(COLLECTION, 'alice', role),
      receiptRead(COLLECTION, OPERATION),
    ]);

    const result = await applyBatch();

    expect(result).toStrictEqual({ kind });
    expect(writtenTables(queries())).toStrictEqual([]);
  },
);

test('DC-20 DC-67 DC-68 an edit writes texts, record, edition, closes, opens and search text, in this order', async () => {
  const { applyBatch, queries } = setup([
    ...threeChangesUpTo([NOTE.versionId, GONE.versionId]),
    ...opened,
    ...readBack,
  ]);

  const result = await applyBatch({ changes: threeChanges, baseEdition: 4 });

  expect(result).toStrictEqual({ ...committed, replayed: false });
  expect(writtenTables(queries())).toStrictEqual([
    'text_scope',
    'stored_text',
    'collection_operation',
    'collection_edition',
    'collection_document_version',
    'collection_document',
    'collection_document_version',
    'collection_search_text',
    'collection_search_chunk',
    'collection_search_text',
  ]);
});

test('DC-75 an edit locks the collection before it reads anything else', async () => {
  const { applyBatch, queries } = setup([...admission, headRead(4)]);

  await applyBatch({ baseEdition: 3 });

  expect(queries()[0]?.text).toMatch(
    /from "document_collection" .* for update$/,
  );
});

test('DC-20 DC-69 an edit that does not close each version once fails and rolls back', async () => {
  const { applyBatch, statements } = setup(threeChangesUpTo([NOTE.versionId]));

  const editing = applyBatch({ changes: threeChanges, baseEdition: 4 });

  await expect(editing).rejects.toThrow('not closed exactly once');
  expect(statements.at(-1)?.text).toMatch(/^rollback/i);
});

test('DC-30 DC-31 a repeated edit gives its first outcome, also to a Reader of a retired collection', async () => {
  const batch = { changes: threeChanges, baseEdition: 4 };
  const { applyBatch, queries } = setup([
    ordinaryRoot(COLLECTION, { retiredAt: 'then' }),
    membership(COLLECTION, 'alice', 'reader'),
    receiptRead(COLLECTION, OPERATION, [
      {
        digest: digestOf(makeBatch(batch)),
        resultKind: 'edition-created',
        resultEdition: 5,
      },
    ]),
    ...readBack,
  ]);

  const result = await applyBatch(batch);

  expect(result).toStrictEqual({ ...committed, replayed: true });
  expect(writtenTables(queries())).toStrictEqual([]);
});

test.each([
  {
    record: 'nothing changed',
    receipt: { resultKind: 'no-op', resultEdition: null },
    expected: { kind: 'no_op', replayed: true },
  },
  {
    record: 'another input',
    receipt: { digest: 'other', resultKind: 'no-op', resultEdition: null },
    expected: { kind: 'operation_conflict' },
  },
  {
    record: 'an edition without its number',
    receipt: { resultKind: 'edition-created', resultEdition: null },
    expected: { kind: 'operation_conflict' },
  },
  {
    record: 'another operation',
    receipt: { resultKind: 'grant-added', resultEdition: 3 },
    expected: { kind: 'operation_conflict' },
  },
])(
  'DC-30 an operation id recorded for $record answers $expected.kind',
  async ({ receipt, expected }) => {
    const { applyBatch } = setup([
      ordinaryRoot(COLLECTION),
      membership(COLLECTION, 'alice', 'owner'),
      receiptRead(COLLECTION, OPERATION, [
        { digest: digestOf(makeBatch()), ...receipt },
      ]),
    ]);

    const result = await applyBatch();

    expect(result).toStrictEqual(expected);
  },
);

test('DC-22 an edit that names an older base conflicts before any text is stored', async () => {
  const { applyBatch } = setup([...admission, headRead(4)]);

  const result = await applyBatch({ baseEdition: 3 });

  expect(result).toStrictEqual({ kind: 'conflict', reason: 'base_edition' });
});

test('DC-23 a batch that is more than one edit of a document must name its base', async () => {
  const { applyBatch } = setup(admission);

  const result = await applyBatch({ changes: threeChanges });

  expect(result.kind).toBe('invalid_input');
});

test('DC-21 DC-23 a change of an older version conflicts and names the document', async () => {
  const { applyBatch } = setup([...admission, ...headReads(4, [NOTE])]);

  const result = await applyBatch({
    changes: [makeRename({ expectedVersionId: UNKNOWN })],
  });

  expect(result).toStrictEqual({
    kind: 'conflict',
    reason: 'version',
    documentId: NOTE.documentId,
  });
});

test('DC-18 an edit that makes two live paths equal names both and writes nothing', async () => {
  const { applyBatch } = setup([
    ...admission,
    ...headReads(4, [NOTE, GONE]),
    titleRead,
  ]);

  const result = await applyBatch({
    changes: [makeRename({ path: 'gone.md' })],
  });

  expect(result).toStrictEqual({
    kind: 'path_conflict',
    collision: { path: 'gone.md', kind: 'duplicate', other: 'gone.md' },
  });
});

test('DC-28 an edit that changes nothing only records its operation id', async () => {
  const { applyBatch, queries } = setup([
    ...admission,
    ...headReads(4, [NOTE]),
    titleRead,
    editRecord('no-op'),
  ]);

  const result = await applyBatch({
    changes: [makeRename({ path: NOTE.path })],
  });

  expect(result).toStrictEqual({ kind: 'no_op', replayed: false });
  expect(writtenTables(queries())).toStrictEqual(['collection_operation']);
});

test('DC-68 an edit of an edition that is not stored fails', async () => {
  const { applyBatch } = setup([
    ...admission,
    ...headReads(4, [NOTE]),
    { ...titleRead, answer: [] },
  ]);

  const editing = applyBatch();

  await expect(editing).rejects.toThrow('Head edition is missing');
});

test('DC-26 restoring a live document conflicts', async () => {
  const { applyBatch } = setup([...admission, ...headReads(4, [NOTE])]);

  const result = await applyBatch({
    changes: [{ kind: 'restore', documentId: NOTE.documentId }],
    baseEdition: 4,
  });

  expect(result).toStrictEqual({
    kind: 'conflict',
    reason: 'not_removed',
    documentId: NOTE.documentId,
  });
});

test('DC-26 restoring from a version the document never had conflicts', async () => {
  const { applyBatch } = setup([
    ...admission,
    ...headReads(4, []),
    {
      statement: /order by .*"from_edition" desc limit/,
      values: [COLLECTION, NOTE.documentId, UNKNOWN, 1],
    },
  ]);

  const result = await applyBatch({
    changes: [
      { kind: 'restore', documentId: NOTE.documentId, fromVersionId: UNKNOWN },
    ],
    baseEdition: 4,
  });

  expect(result).toStrictEqual({
    kind: 'conflict',
    reason: 'version',
    documentId: NOTE.documentId,
  });
});

test('DC-83 an invalid edit opens no transaction, and neither its answer nor the log holds its text', async () => {
  const written = vi.spyOn(process.stdout, 'write');
  const { applyBatch, statements } = setup();

  const result = await applyBatch({
    changes: [{ ...creation, body: 'secret\ud800' }],
  });

  expect(result.kind).toBe('invalid_input');
  expect(JSON.stringify(result)).not.toContain('secret');
  expect(statements).toStrictEqual([]);
  expect(written).not.toHaveBeenCalled();
});

test('DC-23 editing one document is a batch of one update without a base', async () => {
  const { editionWritingService, db } = setup([
    ...admission,
    ...headReads(4, [NOTE]),
  ]);

  const result = await editionWritingService.editDocument(db, alice, {
    collectionId: COLLECTION,
    operationId: OPERATION,
    documentId: NOTE.documentId,
    expectedVersionId: UNKNOWN,
    body: 'next',
  });

  expect(result).toMatchObject({ kind: 'conflict', reason: 'version' });
});

test.each([
  { input: { collectionId: COLLECTION }, named: /operationId: .*documentId: / },
  { input: 'not an edit', named: /^\(input\): / },
])(
  'DC-20 DC-83 editing one document with $input names the faults and opens no transaction',
  async ({ input, named }) => {
    const { editionWritingService, db, statements } = setup();

    const result = await editionWritingService.editDocument(db, alice, input);

    expect.assert(result.kind === 'invalid_input');
    expect(result.issues.join('|')).toMatch(named);
    expect(statements).toStrictEqual([]);
  },
);
