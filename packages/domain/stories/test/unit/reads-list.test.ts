import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { must } from '../fixtures/must.js';
import { createStoryServices } from '../../src/index.js';

const storyServices = createStoryServices();
import { memberStorySchema } from '../../src/schemas/stories.schema.js';
import {
  decodeStoryCursor,
  encodeStoryCursor,
} from '../../src/story/list-cursor.rules.js';
import {
  wellFormed,
  wellFormedScalar,
} from '../../src/story/well-formed.rules.js';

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

/** The one query of the list, which must carry these parameters. */
function listing(rows: Record<string, unknown>[], values: readonly unknown[]) {
  return scriptedDatabase([
    { statement: 'from "story_member"', values, times: 1, answer: rows },
  ]);
}

test('STY-28 STY-48 only the actor readable member rows; fallback title; DTO carries nothing else', async () => {
  const { db, statements } = listing([row(1), row(2, '   ')], ['u', true, 21]);
  const result = await storyServices.stories.listForMember(
    db,
    { userId: 'u' },
    {},
  );
  assert.equal(result.kind, 'ok');
  assert.equal(result.nextCursor, undefined);
  assert.equal(must(result.items[1]).title, 'Untitled story');
  for (const item of result.items) {
    memberStorySchema.parse(item);
  }
  const { text: sql } = must(statements[0]);
  assert.match(sql, /"user_id" = \$1 and "story_member"\."can_read" = \$2/);
});

test('a further row yields a cursor that resumes after the last returned position', async () => {
  const first = await storyServices.stories.listForMember(
    listing([row(3), row(2), row(1)], ['u', true, 3]).db,
    { userId: 'u' },
    { limit: 2 },
  );
  assert.ok(first.kind === 'ok' && first.nextCursor !== undefined);
  assert.equal(first.items.length, 2);
  const next = listing([], ['u', true, at, id(2)]);
  await storyServices.stories.listForMember(
    next.db,
    { userId: 'u' },
    { cursor: first.nextCursor },
  );
});

test('a cursor of another actor or a malformed one is refused before any query', async () => {
  const untouched = scriptedDatabase().db;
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
      await storyServices.stories.listForMember(
        untouched,
        { userId: 'u' },
        { cursor },
      ),
      { kind: 'invalid-cursor' },
    );
  }
  assert.equal(decodeStoryCursor('other', foreign)?.storyId, id(1));
});

test('limit is bounded and unknown input keys are refused', async () => {
  for (const input of [{ limit: 51 }, { limit: 0 }, { userId: 'x' }]) {
    await assert.rejects(
      storyServices.stories.listForMember(
        scriptedDatabase().db,
        { userId: 'u' },
        input,
      ),
    );
  }
});

const storedIntent = JSON.stringify({
  v: 2,
  action: 'create-story',
  actor: 'u',
  input: {
    title: 'T',
    profile: 'default',
    direction: 'D',
    references: [],
  },
});

const promptRequest = {
  title: 'T',
  profile: 'default',
  direction: 'D',
  references: [],
};

/** A key used once, for a story whose creator still is, or no longer is, a member. */
function creationDb(member: boolean, intent = storedIntent) {
  const used = {
    intent,
    digest: 'd',
    storyId: id(7),
    resultConfigurationRevision: 1,
  };
  return scriptedDatabase([
    {
      statement: 'from "story_receipt"',
      values: ['u', 'key-1'],
      answer: [used],
    },
    {
      statement: 'from "story_member"',
      values: ['u', id(7)],
      answer: member ? [{ id: id(9) }] : [],
    },
  ]);
}

test('STY-4 readCreation replays a request that agrees on the fields it names, and writes nothing', async () => {
  const { db } = creationDb(true);
  for (const request of [undefined, promptRequest]) {
    assert.deepEqual(
      await db.transaction((tx) =>
        storyServices.receipts.readCreation(
          tx,
          { userId: 'u' },
          'key-1',
          request,
        ),
      ),
      { kind: 'replayed', storyId: id(7) },
    );
  }
});

test('STY-4 readCreation reports a conflict when a field differs', async () => {
  const { db } = creationDb(true);
  for (const request of [
    { ...promptRequest, title: 'Other' },
    { ...promptRequest, direction: 'Elsewhere.' },
  ]) {
    assert.deepEqual(
      await db.transaction((tx) =>
        storyServices.receipts.readCreation(
          tx,
          { userId: 'u' },
          'key-1',
          request,
        ),
      ),
      { kind: 'conflict' },
    );
  }
});

test('STY-4 readCreation never replays an intent stored in an earlier format', async () => {
  const { db } = creationDb(true, storedIntent.replace('"v":2', '"v":1'));
  assert.deepEqual(
    await db.transaction((tx) =>
      storyServices.receipts.readCreation(
        tx,
        { userId: 'u' },
        'key-1',
        promptRequest,
      ),
    ),
    { kind: 'conflict' },
  );
});

test('STY-4 readCreation is none for a removed member, an unused key and an invalid key', async () => {
  const removed = creationDb(false);
  assert.deepEqual(
    await removed.db.transaction((tx) =>
      storyServices.receipts.readCreation(
        tx,
        { userId: 'u' },
        'key-1',
        promptRequest,
      ),
    ),
    { kind: 'none' },
  );
  const unused = scriptedDatabase([
    { statement: 'from "story_receipt"', values: ['u', 'key-1'] },
  ]);
  assert.deepEqual(
    await unused.db.transaction((tx) =>
      storyServices.receipts.readCreation(tx, { userId: 'u' }, 'key-1'),
    ),
    { kind: 'none' },
  );
  const invalid = scriptedDatabase();
  assert.deepEqual(
    await invalid.db.transaction((tx) =>
      storyServices.receipts.readCreation(tx, { userId: 'u' }, 'k\0'),
    ),
    { kind: 'none' },
  );
});

/** The one query of a story's own row. */
const ofStory = (rows: Record<string, unknown>[]) =>
  scriptedDatabase([
    { statement: 'from "story"', values: [id(1)], answer: rows },
  ]).db;

test('STY-6 the title of a story, the fallback for a blank one, and nothing for a missing story', async () => {
  const title = async (rows: Record<string, unknown>[]) =>
    storyServices.stories.readTitle(ofStory(rows), id(1));
  assert.equal(await title([{ title: 'A lighthouse' }]), 'A lighthouse');
  assert.equal(await title([{ title: '   ' }]), 'Untitled story');
  assert.equal(await title([]), undefined);
});

test('STY-7 the Library id of a story, and nothing for a missing story', async () => {
  const libraryId = async (rows: Record<string, unknown>[]) =>
    storyServices.stories.readLibraryId(ofStory(rows), id(1));
  assert.equal(await libraryId([{ libraryId: id(2) }]), id(2));
  assert.equal(await libraryId([]), undefined);
});

// Selected intent without an implementation; each becomes a test when it is built.
test('STY-22 a participant edits the configuration of a started story', {
  todo: true,
});
test('STY-27 a participant changes or removes a member', { todo: true });
test('STY-33 an account saves, reads, replaces and deletes a draft', {
  todo: true,
});
test('STY-34 a draft keeps its text exactly and refuses one above the bound', {
  todo: true,
});
test('STY-35 an account lists only its own drafts', { todo: true });
test('STY-36 a repeated save replays and a stale one is refused', {
  todo: true,
});
test('STY-37 starting from a draft removes it in the same transaction', {
  todo: true,
});
test('STY-38 a draft is personal data', { todo: true });
test('STY-49 authorized erasure reaches every copy Stories holds', {
  todo: true,
});

test('STY-46: a lone surrogate is never well formed, and NUL only as a scalar', () => {
  assert.equal(wellFormed('a \u{1F600}'), true);
  assert.equal(wellFormed('a\uD800'), false);
  assert.equal(wellFormedScalar('a\uD800'), false);
  assert.equal(wellFormed('a\0'), false);
  assert.equal(wellFormedScalar('a\0'), true);
});
