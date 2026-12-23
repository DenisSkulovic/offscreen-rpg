import assert from 'node:assert/strict';
import { test } from 'node:test';
import { sql } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import { collectionDocumentVersion } from '../../db/index.js';
import { must } from '../../../test/fixtures/must.js';
import { maskedOut } from './mask.mapper.js';

test('DC-58 the excluded ids are bound one parameter each; an empty set adds no condition', () => {
  const column = collectionDocumentVersion.documentId;
  assert.equal(maskedOut(column, new Set()), undefined);
  const { sql: text, params } = new PgDialect().sqlToQuery(
    sql`${must(maskedOut(column, new Set(['a', 'b'])))}`,
  );
  assert.match(text, /"document_id" <> all\(array\[\$1, \$2\]::uuid\[\]\)/);
  assert.deepEqual(params, ['a', 'b']);
});
