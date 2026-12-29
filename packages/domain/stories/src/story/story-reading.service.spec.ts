import assert from 'node:assert/strict';
import { test } from 'vitest';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import { must } from '../../test/fixtures/must.js';
import { id, root, steps, storyId } from '../../test/fixtures/scripted.js';
import { story } from '../db/stories.table.js';
import { encodeStoryCursor } from './list-cursor.rules.js';
import { StoryReadingService } from './story-reading.service.js';
import { StoryRepository } from './story.repository.js';

const service = new StoryReadingService(new StoryRepository());

const at = '2026-12-07 10:00:00.123456+00';
const row = (n: number, title = `Story ${String(n)}`) => ({
  storyId: id(n),
  title,
  canAdmin: n === 1,
  canRead: true,
  canPlay: n % 2 === 0,
  createdAt: at,
});
const rows = (count: number) =>
  Array.from({ length: count }, (_, i) => row(i + 1));

/** The one query of the list, which must carry these parameters. */
function listing(
  answer: Record<string, unknown>[],
  values: readonly unknown[],
) {
  return scriptedDatabase([
    { statement: 'from "story_member"', values, times: 1, answer },
  ]);
}

test('STY-28 STY-48 only the actor readable member rows; fallback title; DTO carries nothing else', async () => {
  const { db, statements } = listing([row(1), row(2, '   ')], ['u', true, 21]);
  const result = await service.listForMember(db, { userId: 'u' }, {});
  assert.equal(result.kind, 'ok');
  assert.equal(result.nextCursor, undefined);
  assert.equal(must(result.items[1]).title, 'Untitled story');
  assert.deepEqual(result.items[0], {
    storyId: id(1),
    title: 'Story 1',
    canAdmin: true,
    canRead: true,
    canPlay: false,
  });
  const { text: sql } = must(statements[0]);
  assert.match(sql, /"user_id" = \$1 and "story_member"\."can_read" = \$2/);
  assert.equal(statements.length, 1);
});

test('STY-28 STY-63 a further row yields a cursor that resumes after the last returned position', async () => {
  const first = await service.listForMember(
    listing([row(3), row(2), row(1)], ['u', true, 3]).db,
    { userId: 'u' },
    { limit: 2 },
  );
  assert.ok(first.kind === 'ok' && first.nextCursor !== undefined);
  assert.equal(first.items.length, 2);
  const next = listing([], ['u', true, at, id(2)]);
  await service.listForMember(
    next.db,
    { userId: 'u' },
    { cursor: first.nextCursor },
  );
});

test('STY-68 a page is 20 by default and at most 50, and a page exactly full at the end has no cursor', async () => {
  for (const [input, size] of [
    [{}, 20],
    [{ limit: 1 }, 1],
    [{ limit: 50 }, 50],
  ] as const) {
    const full = await service.listForMember(
      listing(rows(size), ['u', true, size + 1]).db,
      { userId: 'u' },
      input,
    );
    assert.ok(full.kind === 'ok');
    assert.equal(full.items.length, size);
    assert.equal(full.nextCursor, undefined);
  }
});

test('STY-68 a cursor of 1 to 512 characters is read, and one outside that is refused before any query', async () => {
  const untouched = scriptedDatabase();
  const list = (cursor: string) =>
    service.listForMember(untouched.db, { userId: 'u' }, { cursor });
  for (const cursor of ['c', 'c'.repeat(512)]) {
    assert.deepEqual(await list(cursor), { kind: 'invalid-cursor' });
  }
  for (const cursor of ['', 'c'.repeat(513)]) {
    await assert.rejects(list(cursor));
  }
  assert.equal(untouched.statements.length, 0);
});

test('STY-63 a cursor of another actor or a malformed one is refused before any query', async () => {
  const untouched = scriptedDatabase();
  const foreign = encodeStoryCursor('other', { createdAt: at, storyId: id(1) });
  const badDay = encodeStoryCursor('u', {
    createdAt: '2026-02-30 10:00:00+00',
    storyId: id(1),
  });
  for (const cursor of [foreign, badDay, 'not-a-cursor']) {
    assert.deepEqual(
      await service.listForMember(untouched.db, { userId: 'u' }, { cursor }),
      { kind: 'invalid-cursor' },
    );
  }
  assert.equal(untouched.statements.length, 0);
});

test('STY-47 STY-68 limit is bounded, unknown input keys and a malformed actor are refused before any query', async () => {
  const untouched = scriptedDatabase();
  for (const input of [
    { limit: 51 },
    { limit: 0 },
    { limit: 1.5 },
    { userId: 'x' },
  ]) {
    await assert.rejects(
      service.listForMember(untouched.db, { userId: 'u' }, input),
    );
  }
  await assert.rejects(service.listForMember(untouched.db, { userId: '' }, {}));
  assert.equal(untouched.statements.length, 0);
});

/** The one query of a story's own row, or of no story. */
const ofStory = (stored?: Record<string, unknown>) =>
  scriptedDatabase([
    {
      statement: 'from "story"',
      values: [id(1)],
      answer: storedRows(
        stored === undefined ? [] : [storedRow(story, stored)],
      ),
    },
  ]);

test('STY-6 the title of a story, the fallback for a blank one, and nothing for a missing story', async () => {
  const title = async (stored?: Record<string, unknown>) =>
    service.readTitle(ofStory(stored).db, id(1));
  assert.equal(await title({ title: 'A lighthouse' }), 'A lighthouse');
  assert.equal(await title({ title: '   ' }), 'Untitled story');
  assert.equal(await title(), undefined);
});

test('STY-7 the Library id of a story, and nothing for a missing story, without a lock', async () => {
  const libraryId = async (stored?: Record<string, unknown>) => {
    const { db, statements } = ofStory(stored);
    const found = await service.readLibraryId(db, id(1));
    assert.deepEqual(steps(statements), ['select story']);
    return found;
  };
  assert.equal(await libraryId({ managed_collection_id: id(2) }), id(2));
  assert.equal(await libraryId(), undefined);
});

test('STY-7 the current configuration revision of a story, and nothing for a missing story, without a lock', async () => {
  const revision = async (stored?: Record<string, unknown>) => {
    const { db, statements } = ofStory(stored);
    const found = await service.readConfigurationRevision(db, id(1));
    assert.deepEqual(steps(statements), ['select story']);
    return found;
  };
  assert.equal(await revision({ current_configuration_revision: 3 }), 3);
  assert.equal(await revision(), undefined);
});

test('STY-41 the story root is locked for no key update, and a missing story locks nothing', async () => {
  const lock = async (revision?: number) => {
    const { db, statements } = scriptedDatabase([root(revision)]);
    const locked = await db.transaction((tx) => service.lockRoot(tx, storyId));
    assert.deepEqual(steps(statements), [
      'begin',
      'select story for no key update',
      'commit',
    ]);
    return locked;
  };
  assert.deepEqual(await lock(3), {
    libraryId: id(2),
    currentConfigurationRevision: 3,
  });
  assert.equal(await lock(), undefined);
});

// Selected intent without an implementation; it becomes a test when it is built.
test.todo('STY-65 the list says that a story has ended');
