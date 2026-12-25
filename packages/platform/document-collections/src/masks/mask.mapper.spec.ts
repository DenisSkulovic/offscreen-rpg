import { expect, test } from 'vitest';
import { PgDialect } from 'drizzle-orm/pg-core';
import { collectionDocumentVersion } from '../db/index.js';
import { must } from '../../test/fixtures/must.js';
import { maskedOut } from './mask.mapper.js';

const column = collectionDocumentVersion.documentId;

test('DC-58 the excluded ids are bound one parameter each', () => {
  const condition = must(maskedOut(column, new Set(['a', 'b'])));

  const { sql, params } = new PgDialect().sqlToQuery(condition);

  expect(sql).toMatch(/"document_id" <> ALL \(ARRAY\[\$1, \$2\]::uuid\[\]\)/);
  expect(params).toStrictEqual(['a', 'b']);
});

test('DC-58 an empty set adds no condition', () => {
  expect(maskedOut(column, new Set())).toBe(undefined);
});
