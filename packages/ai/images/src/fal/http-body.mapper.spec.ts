import assert from 'node:assert/strict';
import { test } from 'vitest';
import { isRecord, parseJson } from './http-body.mapper.js';

test('PIX-10 response bytes are read as JSON, and anything else as nothing', () => {
  const bytes = (text: string) => new TextEncoder().encode(text);
  assert.deepEqual(parseJson(bytes('{"a":[1]}')), { a: [1] });
  assert.equal(parseJson(bytes('<html>')), undefined);
  assert.equal(parseJson(bytes('')), undefined);
});

test('PIX-10 only a plain object is a record', () => {
  assert.equal(isRecord({}), true);
  for (const value of [null, [], 'x', 1, true, undefined]) {
    assert.equal(isRecord(value), false, String(value));
  }
});
