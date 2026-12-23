// Specification: what a committed edit writes, in one edition: bodies and receipt before the
// edition, intervals closed before new ones open, then the search text (DC-67, DC-69). Its
// answer, and a replay's, are read back from the edition's own rows.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  scriptedDatabase,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { prepareBody } from '../../src/texts/body.rules.js';
import { createDocumentCollectionServices } from '../../src/document-collections.module.js';
import { prepareBatch } from '../../src/writing/editions/batch.rules.js';
import {
  liveTexts,
  lockedRoot,
  membership,
  storedText,
  storingTexts,
} from '../fixtures/statements.js';

const COLLECTION = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const OPERATION = '4f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';
const uuid = (n: number) => `00000000-0000-4000-8000-00000000000${String(n)}`;
const RENAMED = {
  documentId: uuid(1),
  versionId: uuid(2),
  bodyTextId: uuid(3),
};
const REMOVED = {
  documentId: uuid(4),
  versionId: uuid(5),
  bodyTextId: uuid(6),
};

const openVersion = (version: typeof RENAMED, path: string) => ({
  documentId: version.documentId,
  path,
  title: path,
  mediaType: 'text/markdown',
  labels: [],
  bodyTextId: version.bodyTextId,
  bodyDigest: 'unchanged',
  versionId: version.versionId,
});

const batch = (() => {
  const prepared = prepareBatch({
    collectionId: COLLECTION,
    operationId: OPERATION,
    baseEdition: 4,
    changes: [
      {
        kind: 'create',
        path: 'new.md',
        title: 'New',
        mediaType: 'text/markdown',
        body: 'fresh words',
      },
      {
        kind: 'update',
        documentId: RENAMED.documentId,
        expectedVersionId: RENAMED.versionId,
        path: 'moved.md',
      },
      {
        kind: 'remove',
        documentId: REMOVED.documentId,
        expectedVersionId: REMOVED.versionId,
      },
    ],
  });
  assert.equal(prepared.kind, 'ok');
  return prepared.batch;
})();

const checked = prepareBody('fresh words');
assert.equal(checked.kind, 'ok');
const { sha256 } = checked.body;

/** What edition 5 opened and ended, as its rows say. */
const readBack: ExpectedStatement[] = [
  {
    statement: /from "collection_document_version" .*"from_edition" = /,
    values: [COLLECTION, 5],
    answer: [
      {
        documentId: RENAMED.documentId,
        versionId: uuid(7),
        path: 'moved.md',
      },
    ],
  },
  {
    statement: /from "collection_document_version" .*"to_edition" = /,
    values: [COLLECTION, 5],
    answer: [
      { documentId: RENAMED.documentId },
      { documentId: REMOVED.documentId },
    ],
  },
];

const admitted = (receipt: Record<string, unknown>[]): ExpectedStatement[] => [
  lockedRoot(COLLECTION, [
    { id: COLLECTION, mode: 'ordinary', retiredAt: null, managerScopeId: null },
  ]),
  membership(COLLECTION, 'alice', 'editor'),
  {
    statement: 'from "collection_operation"',
    values: [COLLECTION, OPERATION],
    answer: receipt,
  },
];

/** The database of an edit whose update closes `closed` of the open intervals. */
const editing = (closed: readonly string[]): ExpectedStatement[] => [
  ...admitted([]),
  {
    statement: 'select max("edition")',
    values: [COLLECTION],
    answer: [{ edition: 4 }],
  },
  {
    statement: /"to_edition" is null/,
    values: [COLLECTION],
    times: 1,
    answer: [openVersion(RENAMED, 'old.md'), openVersion(REMOVED, 'gone.md')],
  },
  {
    statement: 'select "title" from "collection_edition"',
    values: [COLLECTION, 4],
    answer: [{ title: 'Notes' }],
  },
  liveTexts(COLLECTION, [sha256], []),
  ...storingTexts(COLLECTION),
  storedText(COLLECTION),
  {
    statement: 'insert into "collection_operation"',
    values: [OPERATION, 'edition-created', 5],
  },
  {
    statement: 'insert into "collection_edition"',
    values: [COLLECTION, 5, 'Notes'],
  },
  {
    statement: 'update "collection_document_version"',
    values: [5, COLLECTION, RENAMED.versionId, REMOVED.versionId],
    answer: closed.map((versionId) => ({ versionId })),
  },
];

const written: ExpectedStatement[] = [
  { statement: 'insert into "collection_document" ', values: [COLLECTION] },
  {
    statement: 'insert into "collection_document_version"',
    // The renamed document keeps its stored body.
    values: [COLLECTION, 5, 'new.md', 'moved.md', RENAMED.bodyTextId],
  },
  {
    statement: 'select text_id from collection_search_text',
    values: [COLLECTION],
    answer: [{ text_id: RENAMED.bodyTextId }],
  },
  {
    statement: 'insert into collection_search_text',
    values: [COLLECTION, 'fresh words'],
    times: 1,
  },
  { statement: 'insert into collection_search_chunk', values: [COLLECTION] },
  {
    statement: 'delete from collection_search_text',
    values: [COLLECTION, [RENAMED.bodyTextId, REMOVED.bodyTextId]],
  },
];

function commit(script: ExpectedStatement[]) {
  const scripted = scriptedDatabase(script);
  const { writing: editionCommits } = createDocumentCollectionServices();
  const result = scripted.db.transaction((tx) =>
    editionCommits.commit(tx, { userId: 'alice' }, { batch, digest: 'd1' }),
  );
  return { result, scripted };
}

const outcome = {
  kind: 'committed',
  edition: 5,
  changed: [
    { documentId: RENAMED.documentId, versionId: uuid(7), path: 'moved.md' },
  ],
  removed: [REMOVED.documentId],
};

test('DC-67 DC-69 an edit writes its bodies, receipt, edition, intervals and search text in order', async () => {
  const { result, scripted } = commit([
    ...editing([RENAMED.versionId, REMOVED.versionId]),
    ...written,
    ...readBack,
  ]);
  assert.deepEqual(await result, { ...outcome, replayed: false });
  const writes = scripted
    .queries()
    .map(
      ({ text }) =>
        /^\s*(insert into|update|delete from) "?(\w+)/.exec(text)?.[2],
    )
    .filter((table) => table !== undefined);
  assert.deepEqual(writes, [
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

test('DC-69 an interval that was not closed exactly once fails the whole edit', async () => {
  const { result, scripted } = commit(editing([RENAMED.versionId]));
  await assert.rejects(result, /not closed exactly once/);
  assert.match(scripted.statements.at(-1)?.text ?? '', /^rollback/i);
});

test('DC-67 a replayed edit answers what its edition changed and writes nothing', async () => {
  const { result, scripted } = commit([
    ...admitted([
      { digest: 'd1', resultKind: 'edition-created', resultEdition: 5 },
    ]),
    ...readBack,
  ]);
  assert.deepEqual(await result, { ...outcome, replayed: true });
  assert.ok(
    scripted.queries().every(({ text }) => /^\s*select/i.test(text)),
    'a replay only reads',
  );
});
