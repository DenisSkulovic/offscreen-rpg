import assert from 'node:assert/strict';
import { test } from 'node:test';
import { isRefusalCode } from './refusal.rules.js';

test('API-41 only a code of the closed table is a refusal code', () => {
  assert.equal(isRefusalCode('forbidden'), true);
  for (const value of [
    'toString',
    '__proto__',
    'secret-code',
    403,
    undefined,
  ]) {
    assert.equal(isRefusalCode(value), false, String(value));
  }
});
