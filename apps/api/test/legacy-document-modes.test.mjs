import assert from 'node:assert/strict';
import test from 'node:test';
import { readConfig } from '../dist/src/config/env.schema.js';

test('API-8 readConfig rejects configured legacy document modes', () => {
  assert.throws(
    () => readConfig({ OFFSCREEN_DOCUMENT_STORE: 's3' }),
    /OFFSCREEN_DOCUMENT_STORE/,
  );
  assert.throws(
    () => readConfig({ OFFSCREEN_DOCUMENT_ROOT: '/tmp/docs' }),
    /OFFSCREEN_DOCUMENT_ROOT/,
  );
  assert.throws(
    () =>
      readConfig({
        OFFSCREEN_DEFAULT_RULE_ROOT_HASH: 'a'.repeat(64),
      }),
    /OFFSCREEN_DEFAULT_RULE_ROOT_HASH/,
  );
  assert.throws(
    () =>
      readConfig({
        OFFSCREEN_DEFAULT_RULE_SOURCE: 'content/rules/example',
      }),
    /OFFSCREEN_DEFAULT_RULE_SOURCE/,
  );
  assert.doesNotThrow(() => readConfig({}));
});
