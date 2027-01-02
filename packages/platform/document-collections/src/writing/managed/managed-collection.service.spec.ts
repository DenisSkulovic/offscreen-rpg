import { expect, test } from 'vitest';
import type { Tx } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';
import {
  ordinaryRoot,
  receiptRead,
  storingTexts,
  writtenTables,
} from '../../../test/fixtures/statements.js';
import { makeTextService } from '../../../test/fixtures/text-service.js';
import { CollectionRepository } from '../../collections/collection.repository.js';
import { CollectionService } from '../../collections/collection.service.js';
import { CollectionLockRepository } from '../../operations/collection-lock.repository.js';
import { canonicalDigest } from '../../operations/operation-digest.rules.js';
import { OperationReceiptRepository } from '../../operations/operation-receipt.repository.js';
import { EditionWriteRepository } from '../editions/edition-write.repository.js';
import { EditionWritingService } from '../editions/edition-writing.service.js';
import { ManagedCollectionService } from './managed-collection.service.js';
import { prepareManagedEdition } from './managed-preparation.rules.js';
import { ManagedCollectionRepository } from './managed.repository.js';
import type { PreparedManagedEdition } from './managed.types.js';

const ID = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const OPERATION = '4f3a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6d';
const manager = { scopeId: 'scope-1', actorId: 'service' };
const creation = { operationId: OPERATION, title: 'Notes' };
const CREATION_DIGEST = canonicalDigest(
  'create-collection',
  { userId: 'service' },
  { scopeId: 'scope-1', title: 'Notes' },
);

/** An empty candidate built on edition 4. */
function makePrepared(): PreparedManagedEdition {
  const result = prepareManagedEdition(manager, {
    collectionId: ID,
    operationId: OPERATION,
    baseEdition: 4,
    changes: [],
  });
  expect.assert(result.kind === 'ok');
  return result.prepared;
}

function managedRoot(managerScopeId: string): ExpectedStatement {
  return ordinaryRoot(ID, { mode: 'managed', managerScopeId });
}

function headRead(edition: number): ExpectedStatement {
  return { statement: 'select max("edition")', answer: [{ edition }] };
}

function rootRead(rows: readonly Record<string, unknown>[]): ExpectedStatement {
  return {
    statement: 'from "document_collection"',
    values: [ID],
    answer: rows,
  };
}

function editionRead(
  rows: readonly Record<string, unknown>[],
): ExpectedStatement {
  return {
    statement: /from "collection_edition" .*order by .*"edition" desc limit/,
    values: [ID, 1],
    answer: rows,
  };
}

function setup(statements: readonly ExpectedStatement[] = []) {
  const locks = new CollectionLockRepository();
  const receipts = new OperationReceiptRepository();
  const managedCollectionService = new ManagedCollectionService(
    new CollectionService(new CollectionRepository(), locks, receipts),
    new ManagedCollectionRepository(),
    new EditionWritingService(
      locks,
      receipts,
      new EditionWriteRepository(),
      makeTextService(),
    ),
  );
  const { db, queries } = scriptedDatabase(statements);
  return {
    managedCollectionService,
    queries,
    run: <T>(work: (tx: Tx) => Promise<T>) => db.transaction(work),
  };
}

test('DC-32 a managed collection is created with its scope and first edition, and without members', async () => {
  const { managedCollectionService, run, queries } = setup([
    {
      statement: 'insert into "document_collection"',
      values: ['service', OPERATION, CREATION_DIGEST, 'managed', 'scope-1'],
      answer: [{ id: ID }],
    },
    { statement: 'insert into "collection_edition"', values: [0, 'Notes'] },
  ]);

  const created = await run((tx) =>
    managedCollectionService.createCollection(tx, manager, creation),
  );

  expect(created).toMatchObject({ kind: 'created', replayed: false });
  expect(writtenTables(queries())).toStrictEqual([
    'document_collection',
    'collection_edition',
  ]);
});

test('DC-30 a repeated managed creation returns the same collection', async () => {
  const { managedCollectionService, run } = setup([
    { statement: 'insert into "document_collection"', answer: [] },
    {
      statement: 'from "document_collection"',
      values: ['service', OPERATION],
      answer: [{ id: ID, digest: CREATION_DIGEST }],
    },
  ]);

  const created = await run((tx) =>
    managedCollectionService.createCollection(tx, manager, creation),
  );

  expect(created).toStrictEqual({
    kind: 'created',
    collectionId: ID,
    replayed: true,
  });
});

test.each([
  {
    fault: 'the scope and all input',
    by: { scopeId: '', actorId: 'service' },
    input: {},
    named: /^manager\.scopeId: .*\|operationId: .*\|title: /,
  },
  {
    fault: 'the scope',
    by: { scopeId: '', actorId: 'service' },
    input: creation,
    named: /^manager\.scopeId: [^|]*$/,
  },
  {
    fault: 'the title',
    by: manager,
    input: { ...creation, title: '' },
    named: /^title: [^|]*$/,
  },
  {
    fault: 'the input as a whole',
    by: manager,
    input: 'not a creation',
    named: /^\(input\): /,
  },
])(
  'DC-32 DC-83 a managed creation names $fault as invalid and reads nothing',
  async ({ by, input, named }) => {
    const { managedCollectionService, run, queries } = setup();

    const result = await run((tx) =>
      managedCollectionService.createCollection(tx, by, input),
    );

    expect.assert(result.kind === 'invalid_input');
    expect(result.issues.join('|')).toMatch(named);
    expect(queries()).toStrictEqual([]);
  },
);

test('DC-98 the manager reads the current edition of its collection', async () => {
  const head = { edition: 2, title: 'Notes', createdAt: 'then' };
  const { managedCollectionService, run } = setup([
    rootRead([{ mode: 'managed', managerScopeId: 'scope-1' }]),
    editionRead([head]),
  ]);

  const result = await run((tx) =>
    managedCollectionService.readCurrentEdition(tx, manager, ID),
  );

  expect(result).toStrictEqual({ kind: 'ok', ...head });
});

test.each([
  { root: 'missing', given: [rootRead([])] },
  {
    root: 'ordinary',
    given: [rootRead([{ mode: 'ordinary', managerScopeId: 'scope-1' }])],
  },
  {
    root: 'of another scope',
    given: [rootRead([{ mode: 'managed', managerScopeId: 'scope-2' }])],
  },
  {
    root: 'without an edition',
    given: [
      rootRead([{ mode: 'managed', managerScopeId: 'scope-1' }]),
      editionRead([]),
    ],
  },
])(
  'DC-98 the current edition of a collection that is $root is not available',
  async ({ given }) => {
    const { managedCollectionService, run } = setup(given);

    const result = await run((tx) =>
      managedCollectionService.readCurrentEdition(tx, manager, ID),
    );

    expect(result).toStrictEqual({ kind: 'not_available' });
  },
);

test.each([
  { other: { scopeId: 'scope-2', actorId: 'service' } },
  { other: { scopeId: 'scope-1', actorId: 'other' } },
])(
  'DC-33 a candidate is not committed by $other, who did not prepare it',
  async ({ other }) => {
    const { managedCollectionService, run, queries } = setup();

    const result = await run((tx) =>
      managedCollectionService.commitEdition(tx, other, makePrepared()),
    );

    expect(result).toStrictEqual({ kind: 'operation_conflict' });
    expect(queries()).toStrictEqual([]);
  },
);

test('DC-34 an empty candidate becomes the next edition', async () => {
  const candidate = makePrepared();
  const { managedCollectionService, run } = setup([
    managedRoot('scope-1'),
    receiptRead(ID, OPERATION),
    headRead(4),
    { statement: 'from "collection_document_version" inner join' },
    {
      statement: 'select "title" from "collection_edition"',
      answer: [{ title: 'Notes' }],
    },
    ...storingTexts(ID),
    {
      statement: 'insert into "collection_operation"',
      values: [
        'service',
        'publish-managed-edition',
        candidate.digest,
        'edition-created',
        5,
      ],
    },
    {
      statement: 'insert into "collection_edition"',
      values: [5, 'Notes', OPERATION],
    },
    { statement: /"from_edition" = /, values: [ID, 5] },
    { statement: /"to_edition" = /, values: [ID, 5] },
  ]);

  const result = await run((tx) =>
    managedCollectionService.commitEdition(tx, manager, candidate),
  );

  expect(result).toStrictEqual({
    kind: 'committed',
    edition: 5,
    replayed: false,
    changed: [],
    removed: [],
  });
});

test.each([
  {
    fault: 'an older base',
    given: [managedRoot('scope-1'), receiptRead(ID, OPERATION), headRead(5)],
    expected: { kind: 'conflict', reason: 'base_edition' },
  },
  {
    fault: 'the collection of another scope',
    given: [managedRoot('scope-9')],
    expected: { kind: 'not_available' },
  },
])(
  'DC-132 a candidate for $fault is refused and writes nothing',
  async ({ given, expected }) => {
    const { managedCollectionService, run, queries } = setup(given);

    const result = await run((tx) =>
      managedCollectionService.commitEdition(tx, manager, makePrepared()),
    );

    expect(result).toStrictEqual(expected);
    expect(writtenTables(queries())).toStrictEqual([]);
  },
);

test.todo(
  'DC-36 a fork reads exactly as its source up to the fork edition, with the same identities',
);

test.todo(
  'DC-37 after a fork, a new edition of either collection never appears in the other',
);

test.todo(
  'DC-38 a fork commits with the consumer transaction or not at all and refuses a missing source',
);
