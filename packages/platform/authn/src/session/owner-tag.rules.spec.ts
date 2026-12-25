import { expect, test } from 'vitest';

import {
  checkOwnerTag,
  deriveOwnerTag,
  deriveOwnerTagKey,
  OWNER_TAG_HEADER,
} from './owner-tag.rules.js';

const SECRET = 'owner-tag-placeholder-secret-1234567890ab';
const SESSION = { userId: 'user-1', sessionId: 'session-1' };
const TAG = deriveOwnerTag(deriveOwnerTagKey(SECRET), SESSION);
const OTHER_TAG = deriveOwnerTag(deriveOwnerTagKey(SECRET), {
  ...SESSION,
  sessionId: 'session-2',
});

test('AN-23 a session has one fixed tag under one secret, whichever instance derives it', () => {
  const tag = deriveOwnerTag(deriveOwnerTagKey(SECRET), SESSION);

  expect(tag).toBe(
    'v1.player.1f100fd963c2644dae498d5aa7e9e49b1315b3c097165a252d6f48849859ac74',
  );
});

test.each([
  { other: 'session', session: { ...SESSION, sessionId: 'session-2' } },
  { other: 'user', session: { ...SESSION, userId: 'user-2' } },
])('AN-73 another $other has another tag', ({ session }) => {
  const tag = deriveOwnerTag(deriveOwnerTagKey(SECRET), session);

  expect(tag).not.toBe(TAG);
});

test('AN-73 the same session has another tag under another secret', () => {
  const key = deriveOwnerTagKey('a-different-placeholder-secret-1234567890');

  const tag = deriveOwnerTag(key, SESSION);

  expect(tag).not.toBe(TAG);
});

test('AN-25 the tag travels in x-offscreen-owner', () => {
  expect(OWNER_TAG_HEADER).toBe('x-offscreen-owner');
});

test('AN-25 no value is missing', () => {
  expect(checkOwnerTag([], TAG)).toBe('missing');
});

test.each([
  { given: 'an empty value', values: [''] },
  { given: 'a value outside the format', values: ['nope'] },
  { given: 'the tag in capitals', values: [TAG.toUpperCase()] },
  { given: 'the tag twice', values: [TAG, TAG] },
  { given: 'the tag twice in one value', values: [`${TAG}, ${TAG}`] },
])('AN-74 $given is malformed', ({ values }) => {
  expect(checkOwnerTag(values, TAG)).toBe('malformed');
});

test.each([
  { given: 'the tag of another session', expected: OTHER_TAG },
  { given: 'a tag of another length', expected: `${TAG}0` },
])('AN-75 $given is changed', ({ expected }) => {
  expect(checkOwnerTag([TAG], expected)).toBe('changed');
});

test('AN-76 the expected tag is not refused', () => {
  expect(checkOwnerTag([TAG], TAG)).toBeUndefined();
});
