// Specification: an edition write decides on the locked root, the member's fresh role, the
// operation receipt and the base edition before it stores anything, and writes bodies and
// receipt before the edition, closes before opens, then search text (DC-67, DC-68, DC-69). A
// statement beyond the facts a case names, a write included, is refused by the stub.
import assert from 'node:assert/strict';
import { test, vi } from 'vitest';
import {
  scriptedDatabase,
  type ExpectedStatement,
  type ScriptedDatabase,
} from '@offscreen/db/testing';
import { createTextStore } from '@offscreen/text-versioning/store';
import {
  liveTexts,
  lockedRoot,
  membership,
  storedText,
  storingTexts,
} from '../../../test/fixtures/statements.js';
import { CollectionLockRepository } from '../../operations/collection-lock.repository.js';
import { canonicalDigest } from '../../operations/operation-digest.rules.js';
import { OperationReceiptRepository } from '../../operations/operation-receipt.repository.js';
import { prepareBody } from '../../texts/body.rules.js';
import { DocumentTextService } from '../../texts/document-text.service.js';
import { SearchTextRepository } from '../../texts/search-text.repository.js';
import { DocumentVersionRepository } from '../../versions/document-version.repository.js';
import { prepareBatch } from './batch.rules.js';
import type { EditAccess } from './edit.types.js';
import { EditionWriteRepository } from './edition-write.repository.js';
import { EditionWritingService } from './edition-writing.service.js';

const writing = new EditionWritingService(
  new CollectionLockRepository(),
  new OperationReceiptRepository(),
  new EditionWriteRepository(),
  new DocumentTextService(
    new SearchTextRepository(),
    new DocumentVersionRepository(),
    createTextStore(),
  ),
);

const COLLECTION = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const OPERATION = '4f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';
const actor = { userId: 'alice' };
const ordinary = { mode: 'ordinary', retiredAt: null, managerScopeId: null };

const locked = (root: object | null) =>
  lockedRoot(COLLECTION, root === null ? [] : [{ id: COLLECTION, ...root }]);
const receiptRead = (rows: Record<string, unknown>[]): ExpectedStatement => ({
  statement: 'from "collection_operation"',
  values: [COLLECTION, OPERATION],
  answer: rows,
});
const headRead = (edition: number): ExpectedStatement => ({
  statement: 'select max("edition") from "collection_edition"',
  values: [COLLECTION],
  answer: [{ edition }],
});
const admittedFacts = [
  locked(ordinary),
  membership(COLLECTION, 'alice', 'editor'),
  receiptRead([]),
];
const writes = (fake: ScriptedDatabase) =>
  fake
    .queries()
    .map(
      ({ text }) =>
        /^\s*(insert into|update|delete from)\s+"?(\w+)/i.exec(text)?.[2],
    )
    .filter((table) => table !== undefined);

const create = {
  kind: 'create',
  path: 'a.md',
  title: 'A',
  mediaType: 'text/markdown',
  body: 'a',
};

function batchOf(
  changes: unknown[],
  baseEdition: number | null = 0,
  title?: string,
) {
  const prepared = prepareBatch({
    collectionId: COLLECTION,
    operationId: OPERATION,
    ...(baseEdition === null ? {} : { baseEdition }),
    ...(title === undefined ? {} : { title }),
    changes,
  });
  assert.equal(prepared.kind, 'ok');
  return prepared.batch;
}

function commit(
  script: ExpectedStatement[],
  {
    changes = [create],
    baseEdition = 0,
    digest = 'd1',
    access,
  }: {
    changes?: unknown[];
    baseEdition?: number | null;
    digest?: string;
    access?: EditAccess;
  } = {},
) {
  const scripted = scriptedDatabase(script);
  const batch = batchOf(changes, baseEdition);
  const result = scripted.db.transaction((tx) =>
    writing.commit(tx, actor, { batch, digest, access }),
  );
  return { result, scripted };
}

test('DC-73 a collection that is absent, managed or without the member reads as not-available alike, before any receipt', async () => {
  for (const script of [
    [locked(null)],
    [locked({ ...ordinary, mode: 'managed', managerScopeId: 's' })],
    [locked(ordinary), membership(COLLECTION, 'alice', undefined)],
  ]) {
    assert.deepEqual(await commit(script).result, { kind: 'not-available' });
  }
});

test('DC-34 a managed write needs the exact managed root and scope, and reads no grant or receipt otherwise', async () => {
  const access = { kind: 'managed', scopeId: 's2' } as const;
  for (const root of [
    { mode: 'managed', retiredAt: null, managerScopeId: 's1' },
    ordinary,
    null,
  ]) {
    assert.deepEqual(await commit([locked(root)], { access }).result, {
      kind: 'not-available',
    });
  }
});

test('DC-30 a replayed operation with another digest conflicts; the same no-op replays', async () => {
  const noop = { digest: 'd1', resultKind: 'no-op', resultEdition: null };
  const answered = (receipt: Record<string, unknown>) =>
    commit([
      locked(ordinary),
      membership(COLLECTION, 'alice', 'owner'),
      receiptRead([receipt]),
    ]).result;
  assert.deepEqual(await answered({ ...noop, digest: 'other' }), {
    kind: 'operation-conflict',
  });
  assert.deepEqual(await answered(noop), { kind: 'no-op', replayed: true });
  for (const receipt of [
    { digest: 'd1', resultKind: 'edition-created', resultEdition: null },
    { digest: 'd1', resultKind: 'something-else', resultEdition: 3 },
  ]) {
    assert.deepEqual(await answered(receipt), { kind: 'operation-conflict' });
  }
});

test('DC-6 DC-9 a reader cannot edit and a retired collection takes no edit: nothing is stored', async () => {
  for (const [role, retiredAt, kind] of [
    ['reader', null, 'forbidden'],
    ['editor', '2026-01-01', 'retired'],
  ] as const) {
    const { result } = commit([
      locked({ ...ordinary, retiredAt }),
      membership(COLLECTION, 'alice', role),
      receiptRead([]),
    ]);
    assert.deepEqual(await result, { kind });
  }
});

test('DC-22 a batch built on an older edition conflicts before any body is stored', async () => {
  const { result } = commit([...admittedFacts, headRead(4)], {
    baseEdition: 3,
  });
  assert.deepEqual(await result, {
    kind: 'conflict',
    reason: 'base-edition',
  });
});

test('DC-22 only a single edit of an existing document may omit the base edition', async () => {
  const { result } = commit(admittedFacts, { baseEdition: null });
  assert.equal((await result).kind, 'invalid-input');
});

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
const openRead = (rows: Record<string, unknown>[]): ExpectedStatement => ({
  statement: /"to_edition" is null/,
  values: [COLLECTION],
  times: 1,
  answer: rows,
});
const titleRead: ExpectedStatement = {
  statement: 'select "title" from "collection_edition"',
  values: [COLLECTION, 4],
  answer: [{ title: 'Notes' }],
};

const threeChanges = [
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
];

const fresh = prepareBody('fresh words');
assert.equal(fresh.kind, 'ok');
const { sha256 } = fresh.body;

/** What edition 5 opened and ended, as its rows say. */
const readBack: ExpectedStatement[] = [
  {
    statement: /from "collection_document_version" .*"from_edition" = /,
    values: [COLLECTION, 5],
    answer: [
      { documentId: RENAMED.documentId, versionId: uuid(7), path: 'moved.md' },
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

/** The database of an edit whose update closes `closed` of the open intervals. */
const editing = (closed: readonly string[]): ExpectedStatement[] => [
  ...admittedFacts,
  headRead(4),
  openRead([openVersion(RENAMED, 'old.md'), openVersion(REMOVED, 'gone.md')]),
  titleRead,
  liveTexts(COLLECTION, [sha256], []),
  ...storingTexts(COLLECTION),
  storedText(COLLECTION),
  {
    statement: 'insert into "collection_operation"',
    values: [OPERATION, 'edit-batch', 'd1', 'edition-created', 5],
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

const outcome = {
  kind: 'committed',
  edition: 5,
  changed: [
    { documentId: RENAMED.documentId, versionId: uuid(7), path: 'moved.md' },
  ],
  removed: [REMOVED.documentId],
};

test('DC-67 DC-69 an edit writes its bodies, receipt, edition, intervals and search text in order, under the root lock', async () => {
  const { result, scripted } = commit(
    [
      ...editing([RENAMED.versionId, REMOVED.versionId]),
      ...written,
      ...readBack,
    ],
    { changes: threeChanges, baseEdition: 4 },
  );
  assert.deepEqual(await result, { ...outcome, replayed: false });
  assert.match(scripted.queries()[0]?.text ?? '', /for update$/);
  assert.deepEqual(writes(scripted), [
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
  const { result, scripted } = commit(editing([RENAMED.versionId]), {
    changes: threeChanges,
    baseEdition: 4,
  });
  await assert.rejects(result, /not closed exactly once/);
  assert.match(scripted.statements.at(-1)?.text ?? '', /^rollback/i);
});

test('DC-30 a replayed edit answers what its edition changed and writes nothing, even after retirement', async () => {
  const { result, scripted } = commit(
    [
      locked({ ...ordinary, retiredAt: 'then' }),
      membership(COLLECTION, 'alice', 'reader'),
      receiptRead([
        { digest: 'd1', resultKind: 'edition-created', resultEdition: 5 },
      ]),
      ...readBack,
    ],
    { changes: threeChanges, baseEdition: 4 },
  );
  assert.deepEqual(await result, { ...outcome, replayed: true });
  assert.deepEqual(writes(scripted), []);
});

const rename = (versionId: string, path = 'moved.md') => ({
  kind: 'rename',
  documentId: RENAMED.documentId,
  expectedVersionId: versionId,
  path,
});

test('DC-21 a stale expected version conflicts naming the document, and nothing is written', async () => {
  const { result } = commit(
    [...admittedFacts, headRead(4), openRead([openVersion(RENAMED, 'old.md')])],
    { changes: [rename(uuid(9))], baseEdition: null },
  );
  assert.deepEqual(await result, {
    kind: 'conflict',
    reason: 'version',
    documentId: RENAMED.documentId,
  });
});

test('DC-18 a path collision is named and nothing is written', async () => {
  const { result } = commit(
    [
      ...admittedFacts,
      headRead(4),
      openRead([
        openVersion(RENAMED, 'old.md'),
        openVersion(REMOVED, 'gone.md'),
      ]),
      titleRead,
    ],
    { changes: [rename(RENAMED.versionId, 'gone.md')], baseEdition: null },
  );
  assert.deepEqual(await result, {
    kind: 'path-conflict',
    collision: { path: 'gone.md', kind: 'duplicate', other: 'gone.md' },
  });
});

test('DC-28 a batch that changes nothing spends its operation id on no-op and creates no edition', async () => {
  const { result, scripted } = commit(
    [
      ...admittedFacts,
      headRead(4),
      openRead([openVersion(RENAMED, 'old.md')]),
      titleRead,
      {
        statement: 'insert into "collection_operation"',
        values: [OPERATION, 'd1', 'no-op'],
      },
    ],
    { changes: [rename(RENAMED.versionId, 'old.md')], baseEdition: null },
  );
  assert.deepEqual(await result, { kind: 'no-op', replayed: false });
  assert.deepEqual(writes(scripted), ['collection_operation']);
});

test('DC-20 a head edition without a stored title is a failure and nothing is written', async () => {
  const { result } = commit([
    ...admittedFacts,
    headRead(0),
    openRead([]),
    { statement: 'select "title" from "collection_edition"' },
  ]);
  await assert.rejects(result, /Head edition is missing/);
});

test('DC-26 restoring a live document is not-removed; a missing or unknown version conflicts', async () => {
  const live = commit(
    [...admittedFacts, headRead(0), openRead([openVersion(RENAMED, 'a.md')])],
    { changes: [{ kind: 'restore', documentId: RENAMED.documentId }] },
  );
  assert.deepEqual(await live.result, {
    kind: 'conflict',
    reason: 'not-removed',
    documentId: RENAMED.documentId,
  });
  const unknown = commit(
    [
      ...admittedFacts,
      headRead(0),
      openRead([]),
      {
        statement: /order by .*"from_edition" desc limit/,
        values: [COLLECTION, RENAMED.documentId, uuid(9), 1],
      },
    ],
    {
      changes: [
        {
          kind: 'restore',
          documentId: RENAMED.documentId,
          fromVersionId: uuid(9),
        },
      ],
    },
  );
  assert.deepEqual(await unknown.result, {
    kind: 'conflict',
    reason: 'version',
    documentId: RENAMED.documentId,
  });
});

test('DC-30 DC-83 a batch is validated and hashed before the transaction opens', async () => {
  const fake = scriptedDatabase();
  const invalid = await writing.applyBatch(fake.db, actor, {
    collectionId: COLLECTION,
    operationId: OPERATION,
    changes: [{ ...create, body: 'secret\ud800' }],
  });
  assert.equal(invalid.kind, 'invalid-input');
  assert.doesNotMatch(JSON.stringify(invalid), /secret/);
  assert.deepEqual(fake.statements, []);
});

test('DC-30 an applied batch is recorded under the digest of its actor and meaning', async () => {
  const input = {
    collectionId: COLLECTION,
    operationId: OPERATION,
    baseEdition: 0,
    changes: [create],
  };
  const prepared = prepareBatch(input);
  assert.ok(prepared.kind === 'ok');
  const digest = canonicalDigest(
    'edit-batch',
    actor,
    prepared.batch.digestInput,
  );
  const fake = scriptedDatabase([
    locked(ordinary),
    membership(COLLECTION, 'alice', 'owner'),
    receiptRead([{ digest, resultKind: 'no-op', resultEdition: null }]),
  ]);
  assert.deepEqual(await writing.applyBatch(fake.db, actor, input), {
    kind: 'no-op',
    replayed: true,
  });
});

test('DC-23 a single edit becomes one update without a base edition', async () => {
  const edit = {
    collectionId: COLLECTION,
    operationId: OPERATION,
    documentId: RENAMED.documentId,
    expectedVersionId: uuid(9),
    body: 'next',
  };
  const fake = scriptedDatabase([
    ...admittedFacts,
    headRead(4),
    openRead([openVersion(RENAMED, 'old.md')]),
  ]);
  assert.deepEqual(await writing.editDocument(fake.db, actor, edit), {
    kind: 'conflict',
    reason: 'version',
    documentId: RENAMED.documentId,
  });
});

test('DC-20 an invalid single edit is invalid-input and opens no transaction', async () => {
  const fake = scriptedDatabase();
  const invalid = await writing.editDocument(fake.db, actor, {
    collectionId: COLLECTION,
    body: 7,
  });
  assert.ok(invalid.kind === 'invalid-input');
  assert.match(invalid.issues.join('|'), /operationId: .*documentId: /);
  assert.deepEqual(fake.statements, []);
});

test('DC-83 a committed, a conflicting and a refused write log no document text', async () => {
  const logged: unknown[] = [];
  for (const name of ['log', 'info', 'warn', 'error', 'debug'] as const) {
    vi.spyOn(console, name).mockImplementation((...values: unknown[]) => {
      logged.push(values);
    });
  }
  await commit(
    [
      ...editing([RENAMED.versionId, REMOVED.versionId]),
      ...written,
      ...readBack,
    ],
    { changes: threeChanges, baseEdition: 4 },
  ).result;
  await commit([...admittedFacts, headRead(4)], { baseEdition: 3 }).result;
  await writing.applyBatch(scriptedDatabase().db, actor, {
    collectionId: COLLECTION,
    operationId: OPERATION,
    changes: [{ ...create, body: 'fresh words\ud800' }],
  });
  assert.deepEqual(logged, []);
});

test('DC-83 a single edit that is not an object names the input as a whole', async () => {
  const fake = scriptedDatabase();
  const invalid = await writing.editDocument(fake.db, actor, 'not an edit');
  assert.ok(invalid.kind === 'invalid-input');
  assert.match(invalid.issues[0] ?? '', /^\(input\): /);
});
