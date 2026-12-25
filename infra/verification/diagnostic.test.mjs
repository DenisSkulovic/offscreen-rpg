import assert from 'node:assert/strict';
import { test } from 'vitest';
import { diagnosticExcerpt } from './diagnostic-engine.mjs';
test('private diagnostic excerpt excludes common credential-bearing lines', () => {
  assert.equal(
    diagnosticExcerpt('failure\npassword=abc\nnext'),
    'failure\nnext',
  );
});
