import { expect, test } from 'vitest';

import { deriveAccountTag, deriveAccountTagKey } from './account-tag.rules.js';
import {
  checkOwnerTag,
  deriveOwnerTag,
  deriveOwnerTagKey,
} from './owner-tag.rules.js';

const SECRET = 'account-tag-placeholder-secret-1234567890';
const TAG = deriveAccountTag(deriveAccountTagKey(SECRET), 'user-1');

test('AN-112 an account has one tag under one secret, whichever instance derives it', () => {
  expect(TAG).toMatch(/^v1\.account\.[0-9a-f]{64}$/);
  expect(deriveAccountTag(deriveAccountTagKey(SECRET), 'user-1')).toBe(TAG);
});

test('AN-113 another user, and another secret, give another tag', () => {
  const other = deriveAccountTagKey('a-different-placeholder-secret-12345678');

  expect(deriveAccountTag(deriveAccountTagKey(SECRET), 'user-2')).not.toBe(TAG);
  expect(deriveAccountTag(other, 'user-1')).not.toBe(TAG);
});

test('AN-114 the key of account tags is not that of owner tags', () => {
  expect(deriveAccountTagKey(SECRET)).not.toStrictEqual(
    deriveOwnerTagKey(SECRET),
  );
  expect(TAG).not.toContain('user-1');
});

test('AN-115 an account tag is refused where the tag of a session is asked', () => {
  const expected = deriveOwnerTag(deriveOwnerTagKey(SECRET), {
    userId: 'user-1',
    sessionId: 'session-1',
  });

  expect(checkOwnerTag([TAG], expected)).toBe('malformed');
});
