import assert from 'node:assert/strict';
import { test } from 'node:test';
import { cursorQuery, numberParam } from './story-play.schema.js';

test('API-14 a passage number is a whole number of one or more', () => {
  assert.equal(numberParam.parse('12'), 12);
  for (const value of ['0', '-1', '1.5', 'x', '']) {
    assert.equal(numberParam.safeParse(value).success, false, value);
  }
});

test('API-14 a page query takes a bounded cursor or before and nothing else', () => {
  assert.deepEqual(cursorQuery.parse({ cursor: 'a', before: 'b' }), {
    cursor: 'a',
    before: 'b',
  });
  assert.deepEqual(cursorQuery.parse({}), {});
  for (const query of [
    { cursor: '' },
    { before: '' },
    { cursor: 'x'.repeat(513) },
    { before: 'x'.repeat(513) },
    { actor: 'x' },
  ]) {
    assert.equal(cursorQuery.safeParse(query).success, false);
  }
});
