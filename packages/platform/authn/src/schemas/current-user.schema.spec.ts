import { expect, test } from 'vitest';

import { currentUserSchema, OWNER_TAG_PATTERN } from './current-user.schema.js';

const HEX = '0f'.repeat(32);
const USER = {
  id: 'user-1',
  name: 'Ada',
  email: 'ada@example.com',
  ownerTag: `v1.player.${HEX}`,
  accountTag: `v1.account.${HEX}`,
};

function accepts(changes: Record<string, unknown>): boolean {
  return currentUserSchema.safeParse({ ...USER, ...changes }).success;
}

test('AN-22 the projection is an id, a name, an email and the two tags', () => {
  expect(currentUserSchema.parse(USER)).toStrictEqual(USER);
});

test.each([
  { field: 'image' },
  { field: 'sessionId' },
  { field: 'token' },
  { field: 'anything' },
])('AN-71 a projection with the field $field is refused', ({ field }) => {
  expect(accepts({ [field]: 'x' })).toBe(false);
});

test.each([
  { field: 'id' },
  { field: 'name' },
  { field: 'email' },
  { field: 'ownerTag' },
  { field: 'accountTag' },
])('AN-71 a projection without the field $field is refused', ({ field }) => {
  expect(accepts({ [field]: undefined })).toBe(false);
});

test('AN-71 a projection with an empty id is refused', () => {
  expect(accepts({ id: '' })).toBe(false);
});

test('AN-74 a tag of the format is accepted', () => {
  expect(`v1.player.${HEX}`).toMatch(OWNER_TAG_PATTERN);
});

test.each([
  { tag: `v1.player.${HEX.slice(1)}` },
  { tag: `v1.player.${HEX}a` },
  { tag: `v1.player.${HEX.toUpperCase()}` },
  { tag: `v2.player.${HEX}` },
  { tag: `v1xplayerx${HEX}` },
  { tag: ` v1.player.${HEX}` },
  { tag: `v1.player.${HEX} ` },
])('AN-71 AN-74 the tag "$tag" is not in the format', ({ tag }) => {
  expect(tag).not.toMatch(OWNER_TAG_PATTERN);
  expect(accepts({ ownerTag: tag })).toBe(false);
});
