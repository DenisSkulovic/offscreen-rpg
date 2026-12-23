import assert from 'node:assert/strict';
import { test } from 'node:test';
import { served } from './refusal.mapper.js';

test('API-21 a Story Play refusal is thrown and a value is returned', () => {
  assert.deepEqual(served({ ok: 1 }), { ok: 1 });
  assert.throws(() => served({ refused: 'not_found' }), {
    name: 'RefusalError',
    code: 'not_found',
    extra: undefined,
  });
  assert.throws(() => served({ refused: 'maximum_changed', maximum: '5' }), {
    code: 'maximum_changed',
    extra: { maximum: '5' },
  });
});

test('API-41 input Story Play finds malformed is invalid_request, as on every other route', () => {
  assert.throws(() => served({ refused: 'invalid_input' }), {
    code: 'invalid_request',
  });
});

test('API-34 a value that only looks empty is served as it is', () => {
  for (const value of [null, undefined, 'refused', [], 0]) {
    assert.equal(served(value), value);
  }
});
