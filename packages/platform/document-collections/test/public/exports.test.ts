import * as root from '@offscreen/document-collections';
import * as db from '@offscreen/document-collections/db';
import * as schemas from '@offscreen/document-collections/schemas';
import { expect, test } from 'vitest';

// Post-build check of the public surface through the package's own export map.

test('DC-95 the root exposes exactly the declared runtime names', () => {
  expect(Object.keys(root).sort()).toStrictEqual([
    'MAX_BATCH_BYTES',
    'MAX_BATCH_CHANGES',
    'MAX_WORKING_BODIES',
    'createDocumentCollectionServices',
    'decodePathCursor',
    'encodePathCursor',
    'matchText',
    'pathSetCollision',
    'pathViolation',
    'prepareManagedEdition',
    'rankingPrefix',
    'readQuery',
    'windowUtf16',
  ]);
});

test('DC-95 DC-125 the one factory creates the listed services and mounts an edition', () => {
  expect(
    Object.keys(root.createDocumentCollectionServices()).sort(),
  ).toStrictEqual([
    'adoption',
    'catalogue',
    'collections',
    'erasure',
    'grep',
    'managed',
    'members',
    'mountEdition',
    'ownCollections',
    'reading',
    'search',
    'writing',
  ]);
});

test('DC-96 ./schemas exposes exactly the declared runtime names', () => {
  expect(Object.keys(schemas).sort()).toStrictEqual([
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
  expect(Object.keys(db).sort()).toStrictEqual([
    'COLLECTION_MODES',
    'GRANT_ROLES',
    'INDEXED_EDITION_MODES',
    'OPERATION_ACTIONS',
    'OPERATION_RESULT_KINDS',
    'collectionAdoption',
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
  expect(DOCUMENT_LIMITS).toStrictEqual({
    pathUnits: 320,
    pathBytes: 1024,
    pathSegments: 16,
    titleCharacters: 200,
    bodyBytes: 524_288,
  });
  expect(pathViolation('characters/keeper.md')).toBe(undefined);
  expect(pathViolation('/a')).toBe('empty_segment');
  expect(pathViolation('a:b')).toBe('forbidden_character');
  expect(pathViolation('a/../b')).toBe('dot_segment');
  const longest = 'a'.repeat(DOCUMENT_LIMITS.pathUnits);
  expect(pathViolation(longest)).toBe(undefined);
  expect(pathViolation(`${longest}a`)).toBe('too_long');
});
