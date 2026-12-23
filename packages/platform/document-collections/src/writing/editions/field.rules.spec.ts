import assert from 'node:assert/strict';
import { test } from 'node:test';
import { buildTextSchema } from './field.rules.js';

test('DC-86 a text field holds 1 to its maximum of code points, without NUL', () => {
  const field = buildTextSchema(3);
  for (const value of ['a', 'abc', '😀😀😀']) {
    assert.equal(field.safeParse(value).success, true, value);
  }
  for (const value of ['', 'abcd', '😀😀😀😀', 'a\0']) {
    assert.equal(field.safeParse(value).success, false, value);
  }
});
