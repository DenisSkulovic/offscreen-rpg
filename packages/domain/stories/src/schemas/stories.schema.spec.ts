import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  listStoriesQuerySchema,
  memberStoryPageSchema,
  memberStorySchema,
} from './stories.schema.js';

const query = (value: unknown) => listStoriesQuerySchema.safeParse(value);
const item = {
  storyId: '00000000-0000-4000-8000-000000000001',
  title: 'T',
  canRead: true,
  canPlay: false,
};

test('STY-28 a list query takes a cursor of 1 to 512 characters and a whole limit of 1 to 50, both optional', () => {
  for (const value of [
    {},
    { cursor: 'c' },
    { cursor: 'c'.repeat(512) },
    { limit: 1 },
    { limit: 50 },
  ]) {
    assert.equal(query(value).success, true, JSON.stringify(value));
  }
  assert.deepEqual(query({ limit: '7' }).data, { limit: 7 });
  for (const value of [
    { cursor: '' },
    { cursor: 'c'.repeat(513) },
    { limit: 0 },
    { limit: 51 },
    { limit: 1.5 },
    { limit: 'x' },
    { userId: 'u' },
  ]) {
    assert.equal(query(value).success, false, JSON.stringify(value));
  }
});

test('STY-28 STY-48 an item is the story id, a title and the two capabilities', () => {
  assert.deepEqual(memberStorySchema.parse(item), item);
  for (const change of [
    { direction: 'private' },
    { storyId: 'x' },
    { title: '' },
    { canRead: undefined },
    { canPlay: undefined },
  ]) {
    assert.equal(
      memberStorySchema.safeParse({ ...item, ...change }).success,
      false,
      JSON.stringify(change),
    );
  }
});

test('STY-28 a page holds at most 50 items and a next cursor of at most 512 characters', () => {
  const ok = (count: number, nextCursor?: string) =>
    memberStoryPageSchema.safeParse({
      items: Array.from({ length: count }, () => item),
      nextCursor,
    }).success;
  assert.equal(ok(50, 'c'.repeat(512)), true);
  assert.equal(ok(0), true);
  assert.equal(ok(51), false);
  assert.equal(ok(1, 'c'.repeat(513)), false);
});
