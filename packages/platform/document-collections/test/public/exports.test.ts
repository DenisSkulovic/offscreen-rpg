import assert from 'node:assert/strict';
import * as root from '@offscreen/document-collections';
import * as db from '@offscreen/document-collections/db';
import * as schemas from '@offscreen/document-collections/schemas';
import { test } from 'vitest';

// Post-build check of the public surface through the package's own export map.
/** The names an entry exports; Node adds the last two to a CommonJS module it imports. */
const exportsOf = (entry: object) =>
  Object.keys(entry)
    .filter((name) => name !== 'default' && name !== 'module.exports')
    .sort();

test('DC-95 the root exposes exactly the declared runtime names', () => {
  assert.deepEqual(exportsOf(root), [
    'MAX_BATCH_BYTES',
    'MAX_BATCH_CHANGES',
    'MAX_WORKING_BODIES',
    'createDocumentCollectionServices',
    'decodePathCursor',
    'encodePathCursor',
    'pathSetCollision',
    'pathViolation',
    'prepareManagedEdition',
    'rankingPrefix',
    'windowUtf16',
  ]);
});

test('DC-95 the one factory creates the listed services and mounts an edition', () => {
  assert.deepEqual(
    Object.keys(root.createDocumentCollectionServices()).sort(),
    [
      'adoption',
      'collections',
      'grep',
      'managed',
      'members',
      'mountEdition',
      'reading',
      'search',
      'writing',
    ],
  );
});

test('DC-96 ./schemas exposes exactly the declared runtime names', () => {
  assert.deepEqual(exportsOf(schemas), [
    'DOCUMENT_LIMITS',
    'collectionDocumentPageSchema',
    'collectionDocumentSchema',
    'collectionPageSchema',
    'collectionsQuerySchema',
    'documentRangeQuerySchema',
    'documentSummarySchema',
    'documentsQuerySchema',
    'editionParamSchema',
  ]);
});

test('DC-97 ./db exposes exactly the declared tables and constants', () => {
  assert.deepEqual(exportsOf(db), [
    'COLLECTION_MODES',
    'GRANT_ROLES',
    'INDEXED_EDITION_MODES',
    'MAX_BODY_BYTES',
    'OPERATION_ACTIONS',
    'OPERATION_RESULT_KINDS',
    'collectionDocument',
    'collectionDocumentVersion',
    'collectionEdition',
    'collectionGrant',
    'collectionIndexedEdition',
    'collectionOperation',
    'collectionSearchChunk',
    'collectionSearchText',
    'documentCollection',
  ]);
});

test('DC-103 one path is checked and the path and title limits are read without committing', () => {
  const { pathViolation } = root;
  const { DOCUMENT_LIMITS } = schemas;
  assert.deepEqual(DOCUMENT_LIMITS, {
    pathUnits: 320,
    pathBytes: 1024,
    pathSegments: 16,
    titleCharacters: 200,
  });
  assert.equal(pathViolation('characters/keeper.md'), undefined);
  assert.equal(pathViolation('/a'), 'empty-segment');
  assert.equal(pathViolation('a:b'), 'forbidden-character');
  assert.equal(pathViolation('a/../b'), 'dot-segment');
  const longest = 'a'.repeat(DOCUMENT_LIMITS.pathUnits);
  assert.equal(pathViolation(longest), undefined);
  assert.equal(pathViolation(`${longest}a`), 'too-long');
});
