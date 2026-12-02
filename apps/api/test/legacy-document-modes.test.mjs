import assert from 'node:assert/strict';
import test from 'node:test';
import { refuseLegacyDocumentModes } from '../dist/src/legacy-document-modes.js';

test('refuseLegacyDocumentModes rejects configured legacy document store modes', () => {
  assert.throws(
    () => refuseLegacyDocumentModes({ OFFSCREEN_DOCUMENT_STORE: 's3' }),
    /retired/,
  );
  assert.throws(
    () => refuseLegacyDocumentModes({ OFFSCREEN_DOCUMENT_ROOT: '/tmp/docs' }),
    /retired/,
  );
  assert.throws(
    () =>
      refuseLegacyDocumentModes({
        OFFSCREEN_DEFAULT_RULE_ROOT_HASH: 'a'.repeat(64),
      }),
    /retired/,
  );
  assert.throws(
    () =>
      refuseLegacyDocumentModes({
        OFFSCREEN_DEFAULT_RULE_SOURCE: 'content/rules/example',
      }),
    /retired/,
  );
  assert.doesNotThrow(() => refuseLegacyDocumentModes({}));
});