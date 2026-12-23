import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  checkOwnerTag,
  deriveOwnerTag,
  deriveOwnerTagKey,
  OWNER_TAG_HEADER,
} from './owner-tag.rules.js';

const SECRET = 'owner-tag-placeholder-secret-1234567890ab';
const key = deriveOwnerTagKey(SECRET);
const tag = deriveOwnerTag(key, 'u1', 's1');

test('AN-23 one session has one tag; another session, user or secret has another', () => {
  // Another instance configured with the same secret derives the same tag.
  assert.equal(deriveOwnerTag(deriveOwnerTagKey(SECRET), 'u1', 's1'), tag);
  for (const other of [
    deriveOwnerTag(key, 'u1', 's2'),
    deriveOwnerTag(key, 'u2', 's1'),
    deriveOwnerTag(
      deriveOwnerTagKey('a-different-placeholder-secret-1234567890'),
      'u1',
      's1',
    ),
  ]) {
    assert.notEqual(other, tag);
  }
});

test('AN-23 a tag has the format of the interface and travels in x-offscreen-owner', () => {
  assert.match(tag, /^v1\.player\.[0-9a-f]{64}$/);
  assert.equal(OWNER_TAG_HEADER, 'x-offscreen-owner');
});

test('AN-25 the check classifies a missing, malformed, changed and matching tag', () => {
  assert.equal(checkOwnerTag([], tag), 'missing');
  for (const values of [
    ['nope'],
    [tag, tag],
    [`${tag}, ${tag}`],
    [tag.toUpperCase()],
    [''],
  ]) {
    assert.equal(
      checkOwnerTag(values, tag),
      'malformed',
      JSON.stringify(values),
    );
  }
  assert.equal(
    checkOwnerTag([deriveOwnerTag(key, 'u1', 's2')], tag),
    'changed',
  );
  assert.equal(checkOwnerTag([tag], tag), 'ok');
  // A value in the format against an expected value of another length.
  assert.equal(checkOwnerTag([tag], `${tag}0`), 'changed');
});
