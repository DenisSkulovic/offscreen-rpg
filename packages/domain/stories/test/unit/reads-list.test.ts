import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { must } from '../fixtures/must.js';
import { listMemberStories } from '../../src/index.js';
import { memberStorySchema } from '../../src/schemas.js';
import {
  decodeStoryCursor,
  encodeStoryCursor,
} from '../../src/stories/list.js';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const at = '2026-12-07 10:00:00.123456+00';
const row = (n: number, title = `Story ${String(n)}`) => ({
  storyId: id(n),
  title,
  canRead: true,
  canPlay: n % 2 === 0,
  createdAt: at,
});

function fakeDb(rows: Record<string, unknown>[]) {
  const { db, statements } = scriptedDatabase(() => rows);
  return { db, statements };
}

test('only the actor readable member rows; fallback title; DTO carries nothing else', async () => {
  const { db, statements } = fakeDb([row(1), row(2, '   ')]);
  const result = await listMemberStories(db, { userId: 'u' }, {});
  assert.equal(result.kind, 'ok');
  assert.equal(result.nextCursor, undefined);
  assert.equal(must(result.items[1]).title, 'Untitled story');
  for (const item of result.items) {
    memberStorySchema.parse(item);
  }
  const { text: sql, values: params } = must(statements[0]);
  assert.match(sql, /"user_id" = \$1 and "story_member"\."can_read" = \$2/);
  assert.deepEqual(params, ['u', true, 21]);
});

test('a further row yields a cursor that resumes after the last returned position', async () => {
  const first = await listMemberStories(
    fakeDb([row(3), row(2), row(1)]).db,
    { userId: 'u' },
    { limit: 2 },
  );
  assert.ok(first.kind === 'ok' && first.nextCursor !== undefined);
  assert.equal(first.items.length, 2);
  const next = fakeDb([]);
  await listMemberStories(
    next.db,
    { userId: 'u' },
    { cursor: first.nextCursor },
  );
  assert.deepEqual(must(next.statements[0]).values.slice(0, -1), [
    'u',
    true,
    at,
    id(2),
  ]);
});

test('a cursor of another actor or a malformed one is refused before any query', async () => {
  const untouched = fakeDb([]).db;
  const foreign = encodeStoryCursor('other', {
    createdAt: at,
    storyId: id(1),
  });
  const badDay = encodeStoryCursor('u', {
    createdAt: '2026-02-30 10:00:00+00',
    storyId: id(1),
  });
  for (const cursor of [foreign, badDay, 'not-a-cursor']) {
    assert.deepEqual(
      await listMemberStories(untouched, { userId: 'u' }, { cursor }),
      { kind: 'invalid-cursor' },
    );
  }
  assert.equal(decodeStoryCursor('other', foreign)?.storyId, id(1));
});

test('limit is bounded and unknown input keys are refused', async () => {
  for (const input of [{ limit: 51 }, { limit: 0 }, { userId: 'x' }]) {
    await assert.rejects(
      listMemberStories(fakeDb([]).db, { userId: 'u' }, input),
    );
  }
});
