import assert from 'node:assert/strict';
import { test } from 'vitest';
import { humanTextSchema } from './descriptor.rules.js';

const accepts = (value: string) => humanTextSchema(4).safeParse(value).success;

test('CPK-8 human text is 1 character to the bound it is given', () => {
  assert.equal(accepts('a'), true);
  assert.equal(accepts('abcd'), true);
  assert.equal(accepts(''), false);
  assert.equal(accepts('abcde'), false);
});

test('Bounds: human text is bounded in UTF-16 units, so an emoji counts as two', () => {
  assert.equal(accepts('😀😀'), true);
  assert.equal(accepts('😀😀a'), false);
});

test('CPK-8 human text refuses NUL and a lone surrogate of either half', () => {
  for (const value of ['a\u0000b', 'a\uD800b', 'a\uDC00b']) {
    assert.equal(accepts(value), false, JSON.stringify(value));
  }
});
