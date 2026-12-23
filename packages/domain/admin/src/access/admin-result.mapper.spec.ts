import assert from 'node:assert/strict';
import { test } from 'node:test';
import { refused, succeeded } from './admin-result.mapper.js';

test('AD-15 a success carries its value and a refusal only its code', () => {
  assert.deepEqual(succeeded({ version: '1' }), {
    ok: true,
    value: { version: '1' },
  });
  assert.deepEqual(refused('forbidden'), { ok: false, code: 'forbidden' });
});
