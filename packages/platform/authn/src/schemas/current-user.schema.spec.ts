import assert from 'node:assert/strict';
import { test } from 'node:test';
import { currentUserSchema, OWNER_TAG_PATTERN } from './current-user.schema.js';

const user = {
  id: 'u1',
  name: 'Ada',
  email: 'ada@example.com',
  ownerTag: `v1.player.${'0f'.repeat(32)}`,
};
const accepts = (value: unknown) => currentUserSchema.safeParse(value).success;

test('AN-22 the projection refuses any other field', () => {
  assert.equal(accepts(user), true);
  for (const field of ['x', 'image', 'sessionId', 'token']) {
    assert.equal(accepts({ ...user, [field]: 1 }), false, field);
  }
});

test('AN-22 the projection needs an id, name, email and tag', () => {
  assert.equal(accepts({ ...user, id: '' }), false);
  for (const field of ['id', 'name', 'email', 'ownerTag']) {
    assert.equal(accepts({ ...user, [field]: undefined }), false, field);
  }
});

test('AN-22 AN-25 a tag is v1.player. and 64 lowercase hex digits', () => {
  const hex = 'a'.repeat(64);
  assert.equal(OWNER_TAG_PATTERN.test(`v1.player.${hex}`), true);
  for (const tag of [
    `v1.player.${hex.slice(1)}`,
    `v1.player.${hex}a`,
    `v1.player.${'A'.repeat(64)}`,
    `v2.player.${hex}`,
    `v1xplayerx${hex}`,
    ` v1.player.${hex}`,
    `v1.player.${hex} `,
  ]) {
    assert.equal(OWNER_TAG_PATTERN.test(tag), false, tag);
    assert.equal(accepts({ ...user, ownerTag: tag }), false, tag);
  }
});
