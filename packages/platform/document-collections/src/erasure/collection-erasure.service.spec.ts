import { expect, test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import type { ExpectedStatement } from '@offscreen/db/testing';

import { makeServerError } from '../../test/fixtures/server-error.js';
import {
  lockedRoot,
  ordinaryRoot,
  writtenTables,
} from '../../test/fixtures/statements.js';
import { CollectionLockRepository } from '../operations/collection-lock.repository.js';
import { CollectionErasureRepository } from './collection-erasure.repository.js';
import { CollectionErasureService } from './collection-erasure.service.js';

const ID = '00000000-0000-4000-8000-000000000001';

const WRITTEN = [
  'document_collection',
  'collection_grant',
  'collection_indexed_edition',
  // The delete of the versions begins with WITH, so only the reopening of them shows.
  'collection_document_version',
  'collection_edition',
  'collection_edition',
  'collection_operation',
  'collection_search_text',
  'collection_document',
  'document_collection',
];

const MARK: ExpectedStatement = { statement: 'update "document_collection"' };

function makeAdoption(edition?: number): ExpectedStatement {
  return {
    statement: 'from "collection_adoption"',
    answer: edition === undefined ? [] : [{ edition }],
  };
}

/** The deletes up to the search texts, and the texts that no kept version uses. */
function makeDeletes(unused: readonly string[]): ExpectedStatement[] {
  return [
    { statement: 'delete from "collection_grant"' },
    { statement: 'delete from "collection_indexed_edition"' },
    {
      statement: 'DELETE FROM collection_document_version',
      answer: unused.map((id) => ({ text_id: id })),
    },
    { statement: 'update "collection_document_version"' },
    { statement: 'update "collection_edition"' },
    { statement: 'delete from "collection_edition"' },
    { statement: 'delete from "collection_operation"' },
    { statement: 'delete from "collection_search_text"' },
  ];
}

const NO_VERSION: ExpectedStatement = {
  statement: 'DELETE FROM collection_document AS made',
};

const ROOT: ExpectedStatement = {
  statement: 'delete from "document_collection"',
};

function setup(statements: readonly ExpectedStatement[]) {
  const erasedScopes: string[] = [];
  const erasedTexts: string[] = [];
  const collectionErasureService = new CollectionErasureService(
    new CollectionLockRepository(),
    new CollectionErasureRepository(),
    {
      eraseScope(_tx, scopeId) {
        erasedScopes.push(scopeId);
        return Promise.resolve();
      },
      eraseTexts(_tx, _scopeId, ids) {
        erasedTexts.push(...ids);
        return Promise.resolve();
      },
    },
  );
  return {
    collectionErasureService,
    erasedScopes,
    erasedTexts,
    ...scriptedDatabase(statements),
  };
}

test('DC-162 DC-184 erasing a collection that nobody adopted locks and marks the root, erases every text and deletes every row, referring rows first', async () => {
  const { collectionErasureService, db, erasedScopes, erasedTexts, queries } =
    setup([
      ordinaryRoot(ID),
      makeAdoption(),
      MARK,
      ...makeDeletes(['text-1']),
      NO_VERSION,
      ROOT,
    ]);

  const result = await collectionErasureService.eraseCollection(db, ID);

  expect(result).toStrictEqual({ kind: 'erased' });
  expect(erasedScopes).toStrictEqual([ID]);
  expect(erasedTexts).toStrictEqual([]);
  expect(writtenTables(queries())).toStrictEqual(WRITTEN);
});

test('DC-181 an adopted collection keeps its root, and only the texts that no kept version uses are erased', async () => {
  const { collectionErasureService, db, erasedScopes, erasedTexts, queries } =
    setup([
      ordinaryRoot(ID),
      makeAdoption(2),
      MARK,
      ...makeDeletes(['text-1']),
      NO_VERSION,
    ]);

  const result = await collectionErasureService.eraseCollection(db, ID);

  expect(result).toStrictEqual({ kind: 'erased' });
  expect(erasedScopes).toStrictEqual([]);
  expect(erasedTexts).toStrictEqual(['text-1']);
  expect(writtenTables(queries())).toStrictEqual(WRITTEN.slice(0, -1));
});

test('DC-166 erasing an erased collection again leaves the mark as it is', async () => {
  const { collectionErasureService, db, queries } = setup([
    lockedRoot(ID, [
      { id: ID, mode: 'erased', retiredAt: null, managerScopeId: null },
    ]),
    makeAdoption(2),
    ...makeDeletes([]),
    NO_VERSION,
  ]);

  const result = await collectionErasureService.eraseCollection(db, ID);

  expect(result).toStrictEqual({ kind: 'erased' });
  expect(writtenTables(queries())).toStrictEqual(WRITTEN.slice(1, -1));
});

test('DC-166 erasing a collection that is gone succeeds and writes nothing', async () => {
  const { collectionErasureService, db, erasedScopes, queries } = setup([
    lockedRoot(ID, []),
  ]);

  const result = await collectionErasureService.eraseCollection(db, ID);

  expect(result).toStrictEqual({ kind: 'erased' });
  expect(erasedScopes).toStrictEqual([]);
  expect(writtenTables(queries())).toStrictEqual([]);
});

test('DC-182 a delete that a key of another package refuses is taken back and reported as in use', async () => {
  const { collectionErasureService, db, statements } = setup([
    ordinaryRoot(ID),
    makeAdoption(),
    MARK,
    {
      statement: 'delete from "collection_grant"',
      answer: Object.assign(makeServerError('violates', '23001'), {
        table: 'consumer_reference',
      }),
    },
  ]);

  const result = await collectionErasureService.eraseCollection(db, ID);

  expect(result).toStrictEqual({ kind: 'in_use' });
  expect(statements.at(-1)?.text).toBe('rollback');
});

test('DC-182 any other failure of a delete reaches the caller', async () => {
  const { collectionErasureService, db } = setup([
    ordinaryRoot(ID),
    makeAdoption(),
    MARK,
    {
      statement: 'delete from "collection_grant"',
      answer: makeServerError('canceled', '57014'),
    },
  ]);

  const erasing = collectionErasureService.eraseCollection(db, ID);

  await expect(erasing).rejects.toMatchObject({ cause: { code: '57014' } });
});

test('DC-188 a marked collection with an adoption left loses what lies after the newest one, and keeps its root', async () => {
  const { collectionErasureService, db, erasedScopes, erasedTexts, queries } =
    setup([makeAdoption(2), ...makeDeletes(['text-1']), NO_VERSION]);

  await db.transaction((tx) => collectionErasureService.eraseUnadopted(tx, ID));

  expect(erasedScopes).toStrictEqual([]);
  expect(erasedTexts).toStrictEqual(['text-1']);
  expect(writtenTables(queries())).toStrictEqual(WRITTEN.slice(1, -1));
});

test('DC-188 a marked collection without any adoption goes whole', async () => {
  const { collectionErasureService, db, erasedScopes, queries } = setup([
    makeAdoption(),
    ...makeDeletes([]),
    NO_VERSION,
    ROOT,
  ]);

  await db.transaction((tx) => collectionErasureService.eraseUnadopted(tx, ID));

  expect(erasedScopes).toStrictEqual([ID]);
  expect(writtenTables(queries())).toStrictEqual(WRITTEN.slice(1));
});

test('DC-191 erasing the content alone erases every text and row, and deletes no root', async () => {
  const { collectionErasureService, db, erasedScopes, queries } = setup([
    ordinaryRoot(ID),
    makeAdoption(),
    MARK,
    ...makeDeletes([]),
    NO_VERSION,
  ]);

  const result = await db.transaction((tx) =>
    collectionErasureService.eraseContent(tx, ID),
  );

  expect(result).toStrictEqual({ kind: 'erased' });
  expect(erasedScopes).toStrictEqual([ID]);
  expect(writtenTables(queries())).toStrictEqual(WRITTEN.slice(0, -1));
});

test('DC-182 DC-191 a refused erasure of content is taken back to its savepoint, and the transaction goes on', async () => {
  const { collectionErasureService, db, statements } = setup([
    ordinaryRoot(ID),
    makeAdoption(),
    MARK,
    {
      statement: 'delete from "collection_grant"',
      answer: Object.assign(makeServerError('violates', '23001'), {
        table: 'consumer_reference',
      }),
    },
  ]);

  const result = await db.transaction((tx) =>
    collectionErasureService.eraseContent(tx, ID),
  );

  expect(result).toStrictEqual({ kind: 'in_use' });
  expect(statements.at(-2)?.text).toMatch(/^rollback to savepoint/);
  expect(statements.at(-1)?.text).toBe('commit');
});
