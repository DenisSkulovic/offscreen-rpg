import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  isPlainJson,
  sanitizeCost,
  sanitizeQuantity,
} from './result-values.rules.js';

const nested = (depth: number) => {
  let value: unknown = 1;
  for (let at = 0; at < depth; at += 1) {
    value = [value];
  }
  return value;
};

const bare = { a: 1 };
Reflect.setPrototypeOf(bare, null);

test('MOD-27: only finite plain JSON within depth 32 is accepted', () => {
  for (const value of [{ a: [1, 'x', null, true] }, bare, nested(32)]) {
    assert.equal(isPlainJson(value), true);
  }
  for (const value of [
    Number.NaN,
    Infinity,
    () => 1,
    new Date(),
    undefined,
    1n,
    Symbol('x'),
    [undefined],
    { a: new Map() },
    nested(33),
  ]) {
    assert.equal(isPlainJson(value), false);
  }
});

test('MOD-18: a malformed quantity is unresolved, and an absent or known one is kept', () => {
  assert.deepEqual(sanitizeQuantity({ state: 'absent', value: 3 }), {
    state: 'absent',
  });
  assert.deepEqual(sanitizeQuantity({ state: 'known', value: 0 }), {
    state: 'known',
    value: 0,
  });
  for (const bad of [
    'x',
    null,
    {},
    { state: 'other' },
    { state: 'known' },
    { state: 'known', value: -1 },
    { state: 'known', value: 1.5 },
    { state: 'known', value: '1' },
  ]) {
    assert.deepEqual(sanitizeQuantity(bad), { state: 'unresolved' });
  }
});

test('MOD-88: a malformed cost is unresolved, and a cost is known only as text', () => {
  assert.deepEqual(sanitizeCost({ state: 'absent' }), { state: 'absent' });
  assert.deepEqual(sanitizeCost({ state: 'known', value: '3' }), {
    state: 'known',
    value: '3',
  });
  for (const bad of [
    null,
    'x',
    {},
    { state: 'other' },
    { state: 'known' },
    { state: 'known', value: 3 },
  ]) {
    assert.deepEqual(sanitizeCost(bad), { state: 'unresolved' });
  }
});
