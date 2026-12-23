import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { decodeStoryCursor, encodeStoryCursor } from './list-cursor.rules.js';

const storyId = '00000000-0000-4000-8000-000000000001';
const at = '2026-12-07 10:00:00.123456+00';
const bound = createHash('sha256').update('u').digest('hex').slice(0, 16);
const cursorOf = (value: unknown) =>
  Buffer.from(JSON.stringify(value)).toString('base64url');
const withTime = (createdAt: string) => cursorOf([bound, createdAt, storyId]);

test('STY-28 a cursor gives its actor the position it was made from, and no other actor anything', () => {
  const position = { createdAt: at, storyId };
  const cursor = encodeStoryCursor('u', position);
  assert.deepEqual(decodeStoryCursor('u', cursor), position);
  assert.equal(decodeStoryCursor('other', cursor), undefined);
});

test('STY-28 a time as PostgreSQL writes it is a position', () => {
  for (const createdAt of [
    '2026-01-31 00:00:00+00',
    '2028-02-29 23:59:59.1-05:30',
  ]) {
    assert.equal(
      decodeStoryCursor('u', withTime(createdAt))?.createdAt,
      createdAt,
    );
  }
});

test('STY-28 a malformed cursor gives no position', () => {
  for (const cursor of [
    '',
    'not-a-cursor',
    cursorOf({}),
    cursorOf([bound, at]),
    cursorOf([bound, at, storyId, 'more']),
    cursorOf([bound, at, 'not-a-uuid']),
    cursorOf([bound, 1, storyId]),
    withTime('2026-02-29 10:00:00+00'),
    withTime('2026-02-30 10:00:00+00'),
    withTime('2026-13-01 10:00:00+00'),
    withTime('2026-12-07 24:00:00+00'),
    withTime('2026-12-07 10:60:00+00'),
    withTime('2026-12-07 10:00:00.1234567+00'),
    withTime('2026-12-07 10:00:00'),
    withTime(`${at} `),
    withTime(` ${at}`),
  ]) {
    assert.equal(decodeStoryCursor('u', cursor), undefined, cursor);
  }
});
