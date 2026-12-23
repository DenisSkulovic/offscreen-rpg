import assert from 'node:assert/strict';
import { test } from 'node:test';
import { text } from './input-value.rules.js';

test('USG-46 a text is 1 to its bound of UTF-8 bytes, counted in bytes, without NUL', () => {
  const accepts = (value: string) => text(4).safeParse(value).success;
  assert.equal(accepts('éé'), true);
  assert.equal(accepts('ééé'), false);
  assert.equal(accepts(''), false);
  assert.equal(accepts('a\0'), false);
});
