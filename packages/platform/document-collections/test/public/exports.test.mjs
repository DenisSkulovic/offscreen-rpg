import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { test } from 'node:test';

// Post-build check of the public surface through the package's own export map.
// The package is CommonJS, so it is read with require to see only its own names.
const require = createRequire(import.meta.url);

test('DC-95 the root exposes exactly the declared runtime names', () => {
  const api = require('@offscreen/document-collections');
  assert.deepEqual(Object.keys(api).sort(), [
    'MAX_BATCH_BYTES',
    'MAX_BATCH_CHANGES',
    'MAX_WORKING_BODIES',
    'adoptCurrentEdition',
    'applyBatch',
    'boundedMatch',
    'commitManagedEdition',
    'createCollection',
    'createManagedCollection',
    'decodePathCursor',
    'documentHistory',
    'editDocument',
    'editionFilesystem',
    'encodePathCursor',
    'getCurrentEdition',
    'getManagedEdition',
    'grepEdition',
    'listCollections',
    'listDocumentHistory',
    'listDocuments',
    'listDocumentsAt',
    'listDocumentsByPathAt',
    'pathSetCollision',
    'pathViolation',
    'prepareManagedEdition',
    'previewDocument',
    'previewDocuments',
    'rankWorkingBodies',
    'rankingPrefix',
    'readDocument',
    'readDocumentAt',
    'readEditionChanges',
    'readVersionMetadata',
    'requireAdoptableEdition',
    'restoreCollection',
    'retireCollection',
    'revokeGrant',
    'searchDocuments',
    'searchDocumentsAt',
    'setGrantRole',
    'windowUtf16',
  ]);
});

test('DC-96 ./schemas exposes exactly the declared runtime names', () => {
  const api = require('@offscreen/document-collections/schemas');
  assert.deepEqual(Object.keys(api).sort(), [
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
  const api = require('@offscreen/document-collections/db');
  assert.deepEqual(Object.keys(api).sort(), [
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
  const { pathViolation } = require('@offscreen/document-collections');
  const {
    DOCUMENT_LIMITS,
  } = require('@offscreen/document-collections/schemas');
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
