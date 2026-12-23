// Statements that no other unit test reached: refusals and integrity failures decided before or
// without the store. The transactional flows are in test/integration.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  decodePathCursor,
  encodePathCursor,
} from '../../src/reading/members/path-cursor.rules.js';

test('DC-53 a continuation that is not an object, is foreign or carries a NUL path is refused', () => {
  const view = ['c', 2];
  const encode = (value: unknown) =>
    Buffer.from(JSON.stringify(value), 'utf8').toString('base64url');
  assert.equal(
    decodePathCursor(view, Buffer.from('{', 'utf8').toString('base64url')),
    undefined,
  );
  assert.equal(decodePathCursor(view, encode(null)), undefined);
  assert.equal(decodePathCursor(view, encode(7)), undefined);
  assert.equal(decodePathCursor(view, encode({ p: 'a.md' })), undefined);
  assert.equal(
    decodePathCursor(view, encode({ h: 'x', p: 'a.md' })),
    undefined,
  );
  assert.equal(
    decodePathCursor(view, encodePathCursor(['other'], 'a.md')),
    undefined,
  );
  assert.equal(
    decodePathCursor(view, encodePathCursor(view, 'a\0b')),
    undefined,
  );
  assert.equal(decodePathCursor(view, 'a'.repeat(5000)), undefined);
  assert.equal(
    decodePathCursor(view, encodePathCursor(view, 'a/b.md')),
    'a/b.md',
  );
});
