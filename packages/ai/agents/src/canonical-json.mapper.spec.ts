// Specification of canonical JSON, which call comparisons and digests rest on (AGT-22, AGT-62).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  canonicalJson,
  jsonBytes,
  copyAsJson,
  jsonText,
} from './canonical-json.mapper.js';

test('AGT-62 canonical JSON sorts keys at every depth and drops undefined members', () => {
  assert.equal(
    canonicalJson({ b: [{ d: 1, c: 'x' }], a: null, gone: undefined }),
    '{"a":null,"b":[{"c":"x","d":1}]}',
  );
  assert.equal(canonicalJson([undefined, 1]), '[null,1]');
  assert.equal(canonicalJson(undefined), 'null');
});

test('AGT-10 a value with no JSON form has no JSON text and no copy', () => {
  for (const value of [undefined, () => 1, Symbol('s')]) {
    assert.equal(jsonText(value), undefined);
    assert.equal(copyAsJson(value), undefined);
  }
});

test('AGT-70 a JSON copy is plain data that shares nothing with its source', () => {
  const source = { at: new Date(0), list: [1, true, null, 'a'] };
  const copy = copyAsJson(source);
  assert.deepEqual(copy, {
    at: '1970-01-01T00:00:00.000Z',
    list: [1, true, null, 'a'],
  });
  source.list.push(2);
  assert.equal(JSON.stringify(copy).includes('2]'), false);
  assert.throws(() => copyAsJson({ n: 1n }), TypeError);
});

test('AGT-17 a value with no JSON form has no size', () => {
  assert.equal(jsonBytes('é'), 4);
  assert.equal(jsonBytes(undefined), undefined);
  assert.equal(jsonBytes(1n), undefined);
});
