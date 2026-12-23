import assert from 'node:assert/strict';
import { test } from 'node:test';
import { decodeDirection, encodeDirection } from './direction.mapper.js';

test('STY-46 direction encoding round-trips exactly', () => {
  for (const d of [
    '',
    'a"b\\c\n\t\u2028',
    'x\0y',
    '\u{1F600}',
    '\0'.repeat(24000),
  ]) {
    assert.equal(decodeDirection(encodeDirection(d)), d);
  }
  assert.equal(encodeDirection('\0'.repeat(24000)).length, 144002);
  assert.throws(() => decodeDirection('7'), {
    message: 'stored direction is not a JSON string',
  });
});

test('STY-46 the stored form holds no NUL', () => {
  assert.equal(encodeDirection('x\0y'), '"x\\u0000y"');
});
