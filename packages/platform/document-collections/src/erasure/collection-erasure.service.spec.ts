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

const DELETED = [
  'collection_search_text',
  'collection_indexed_edition',
  'collection_document_version',
  'collection_document',
  'collection_edition',
  'collection_grant',
  'collection_operation',
  'document_collection',
];

const MARK: ExpectedStatement = { statement: 'update "document_collection"' };

function makeAdoption(adopted: boolean): ExpectedStatement {
  return {
    statement: 'from "collection_adoption"',
    answer: adopted ? [{ edition: 1 }] : [],
  };
}

function makeDeletes(): ExpectedStatement[] {
  return DELETED.map((table) => ({ statement: `delete from "${table}"` }));
}

function setup(statements: readonly ExpectedStatement[]) {
  const erasedScopes: string[] = [];
  const collectionErasureService = new CollectionErasureService(
    new CollectionLockRepository(),
    new CollectionErasureRepository(),
    {
      eraseScope(_tx, scopeId) {
        erasedScopes.push(scopeId);
        return Promise.resolve();
      },
    },
  );
  return {
    collectionErasureService,
    erasedScopes,
    ...scriptedDatabase(statements),
  };
}

test('DC-162 DC-184 erasing locks and marks the root, erases the texts and deletes every row, referring rows first', async () => {
  const { collectionErasureService, db, erasedScopes, queries } = setup([
    ordinaryRoot(ID),
    makeAdoption(false),
    MARK,
    ...makeDeletes(),
  ]);

  const result = await collectionErasureService.eraseCollection(db, ID);

  expect(result).toStrictEqual({ kind: 'erased' });
  expect(erasedScopes).toStrictEqual([ID]);
  expect(writtenTables(queries())).toStrictEqual([
    'document_collection',
    ...DELETED,
  ]);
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

test('DC-182 a collection of which somebody holds an adoption is in use and nothing of it is erased', async () => {
  const { collectionErasureService, db, erasedScopes, queries } = setup([
    ordinaryRoot(ID),
    makeAdoption(true),
  ]);

  const result = await collectionErasureService.eraseCollection(db, ID);

  expect(result).toStrictEqual({ kind: 'in_use' });
  expect(erasedScopes).toStrictEqual([]);
  expect(writtenTables(queries())).toStrictEqual([]);
});

test('DC-182 a delete that a key of another package refuses is taken back and reported as in use', async () => {
  const { collectionErasureService, db, statements } = setup([
    ordinaryRoot(ID),
    makeAdoption(false),
    MARK,
    {
      statement: 'delete from "collection_search_text"',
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
    makeAdoption(false),
    MARK,
    {
      statement: 'delete from "collection_search_text"',
      answer: makeServerError('canceled', '57014'),
    },
  ]);

  const erasing = collectionErasureService.eraseCollection(db, ID);

  await expect(erasing).rejects.toMatchObject({ cause: { code: '57014' } });
});
