import assert from 'node:assert/strict';
import { test } from 'vitest';
import { parseJson } from './release-document.mapper.js';

test('CPK-23 a descriptor is read as UTF-8 JSON', () => {
  assert.deepEqual(parseJson(Buffer.from('{"a":"é"}'), 'x.json'), { a: 'é' });
});

test('CPK-23 bytes that are not UTF-8 are refused by the descriptor name', () => {
  assert.throws(() => parseJson(Buffer.from([0x22, 0xff, 0x22]), 'x.json'), {
    message: 'x.json is not valid UTF-8',
  });
});

test('CPK-23 text that is not JSON, or starts with a byte order mark, is refused', () => {
  for (const text of ['{', '', '\uFEFF{}']) {
    assert.throws(() => parseJson(Buffer.from(text), 'x.json'), {
      message: 'x.json is not valid JSON',
    });
  }
});
