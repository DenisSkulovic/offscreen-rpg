import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  bigintText,
  boundedText,
  hasControlCharacter,
  utf8Length,
} from './values.rules.js';

test('AD-66 text is bounded by UTF-8 bytes, at least one', () => {
  assert.equal(utf8Length('é€'), 5);
  const schema = boundedText(4);
  assert.ok(schema.safeParse('éé').success);
  assert.ok(!schema.safeParse('ééa').success);
  assert.ok(!schema.safeParse('').success);
});

test('AD-66 every control character is found, printable text is not', () => {
  for (const control of ['\u0000', '\n', '\t', '\u007f', '\u0085']) {
    assert.ok(hasControlCharacter(`a${control}`));
  }
  assert.ok(!hasControlCharacter('é a'));
});

test('AD-66 AD-67 an amount is whole decimal text from its minimum to the largest bigint', () => {
  const schema = bigintText(1n);
  assert.ok(schema.safeParse('1').success);
  assert.ok(schema.safeParse('9223372036854775807').success);
  for (const text of ['0', '9223372036854775808', '01', '-1', '1.0', 'x']) {
    assert.ok(!schema.safeParse(text).success, text);
  }
});
