import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  isRefusalCode,
  REFUSAL_STATUS,
  RETRY_AFTER_SECONDS,
} from './refusal.rules.js';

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

test('API-76 a membership being ended is a state conflict that names no time to wait', () => {
  assert.equal(REFUSAL_STATUS.membership_ending, 409);
  assert.equal(RETRY_AFTER_SECONDS.membership_ending, undefined);
});
