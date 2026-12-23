import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isSerializationFailure } from './serialization.rules.js';

test('DC-77 a serialization failure is SQLSTATE 40001, also wrapped as a cause', () => {
  assert.equal(isSerializationFailure({ code: '40001' }), true);
  assert.equal(isSerializationFailure({ cause: { code: '40001' } }), true);
  for (const other of [
    { code: '23505' },
    { cause: { code: '57014' } },
    { cause: null, code: '23505' },
    new Error('x'),
    '40001',
    null,
    undefined,
  ]) {
    assert.equal(isSerializationFailure(other), false);
  }
});
