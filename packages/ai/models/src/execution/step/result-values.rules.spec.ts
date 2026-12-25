import { expect, test } from 'vitest';
import {
  isPlainJson,
  sanitizeCost,
  sanitizeQuantity,
} from './result-values.rules.js';

/** The number 1 inside `depth` lists. */
function makeNested(depth: number): unknown {
  return Array.from({ length: depth }).reduce<unknown>((value) => [value], 1);
}

test.each([
  { form: 'nested object', value: { a: [1, 'x', null, true] } },
  {
    form: 'object without a prototype',
    value: Object.setPrototypeOf({ a: 1 }, null) as unknown,
  },
  { form: 'list 32 deep', value: makeNested(32) },
])('MOD-101 a $form is JSON input', ({ value }) => {
  const plain = isPlainJson(value);

  expect(plain).toBe(true);
});

test.each([
  { form: 'number that is none', value: Number.NaN },
  { form: 'infinite number', value: Infinity },
  { form: 'function', value: () => 1 },
  { form: 'date', value: new Date(0) },
  { form: 'missing value', value: undefined },
  { form: 'big integer', value: 1n },
  { form: 'symbol', value: Symbol('x') },
  { form: 'list with a gap', value: [undefined] },
  { form: 'object with a map', value: { a: new Map() } },
  { form: 'list 33 deep', value: makeNested(33) },
])('MOD-27 MOD-101 a $form is no JSON input', ({ value }) => {
  const plain = isPlainJson(value);

  expect(plain).toBe(false);
});

test('MOD-117 an absent token total stays absent, whatever stands beside it', () => {
  const quantity = sanitizeQuantity({ state: 'absent', value: 3 });

  expect(quantity).toStrictEqual({ state: 'absent' });
});

test('MOD-116 a known token total of zero is kept', () => {
  const quantity = sanitizeQuantity({ state: 'known', value: 0 });

  expect(quantity).toStrictEqual({ state: 'known', value: 0 });
});

test.each([
  { bad: 'x' },
  { bad: null },
  { bad: {} },
  { bad: { state: 'other' } },
  { bad: { state: 'known' } },
  { bad: { state: 'known', value: -1 } },
  { bad: { state: 'known', value: 1.5 } },
  { bad: { state: 'known', value: '1' } },
])('MOD-116 the token total $bad is not usable', ({ bad }) => {
  const quantity = sanitizeQuantity(bad);

  expect(quantity).toStrictEqual({ state: 'unresolved' });
});

test.each([
  { cost: { state: 'absent' } },
  { cost: { state: 'known', value: '3' } },
])('MOD-88 the cost $cost is kept', ({ cost }) => {
  const sanitized = sanitizeCost(cost);

  expect(sanitized).toStrictEqual(cost);
});

test.each([
  { bad: null },
  { bad: 'x' },
  { bad: {} },
  { bad: { state: 'other' } },
  { bad: { state: 'known' } },
  { bad: { state: 'known', value: 3 } },
])('MOD-88 the cost $bad, which is no text, is not taken', ({ bad }) => {
  const sanitized = sanitizeCost(bad);

  expect(sanitized).toStrictEqual({ state: 'unresolved' });
});
