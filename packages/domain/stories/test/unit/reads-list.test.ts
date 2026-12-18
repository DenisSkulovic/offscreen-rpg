import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { must } from '../fixtures/must.js';
import {
  listMemberStories,
  readCreation,
  readStoryLibraryId,
  readStoryTitle,
} from '../../src/index.js';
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

const level = 'reference-only';
const settings = {
  overrides: {},
  invention: {
    characters: level,
    places: level,
    groups: level,
    worldElements: level,
    history: level,
  },
  inventionPreset: 'custom',
};
const pin = { key: 'k', version: 1, digest: 'a'.repeat(64) };
const storedIntent = JSON.stringify({
  v: 2,
  action: 'create-story',
  actor: 'u',
  input: {
    title: 'T',
    profile: 'default',
    direction: 'D',
    references: [],
    creativeSettings: settings,
    origin: { kind: 'prepared', pin },
  },
});

function creationDb(member: boolean) {
  return scriptedDatabase((statement) => {
    const text = statement.text.toLowerCase();
    if (text.includes('"story_receipt"')) {
      return [
        {
          intent: storedIntent,
          digest: 'd',
          storyId: id(7),
          resultConfigurationRevision: 1,
        },
      ];
    }
    return member ? [{ id: id(9) }] : [];
  });
}

test('STY-4 readCreation replays a request that agrees on the fields it names, and writes nothing', async () => {
  const { db, statements } = creationDb(true);
  for (const request of [
    undefined,
    { kind: 'prepared' as const, pin, creativeSettings: settings },
  ]) {
    assert.deepEqual(
      await db.transaction((tx) =>
        readCreation(tx, { userId: 'u' }, 'key-1', request),
      ),
      { kind: 'replayed', storyId: id(7) },
    );
  }
  const sql = statements.map((s) => s.text.toLowerCase());
  assert.ok(sql.some((text) => text.startsWith('select')));
  assert.ok(!sql.some((text) => /^(insert|update|delete)/.test(text)));
});

test('STY-4 readCreation reports a conflict when a named field differs', async () => {
  const { db } = creationDb(true);
  for (const request of [
    {
      kind: 'prepared' as const,
      pin: { ...pin, version: 2 },
      creativeSettings: settings,
    },
    { kind: 'prepared' as const, pin },
    {
      kind: 'prepared' as const,
      pin,
      creativeSettings: { ...settings, inventionPreset: 'open-world' },
    },
  ]) {
    assert.deepEqual(
      await db.transaction((tx) =>
        readCreation(tx, { userId: 'u' }, 'key-1', request),
      ),
      { kind: 'conflict' },
    );
  }
});

test('STY-4 readCreation is none for a removed member, an unused key and an invalid key', async () => {
  const removed = creationDb(false);
  assert.deepEqual(
    await removed.db.transaction((tx) =>
      readCreation(tx, { userId: 'u' }, 'key-1', {
        kind: 'prepared',
        pin,
      }),
    ),
    { kind: 'none' },
  );
  const unused = fakeDb([]);
  assert.deepEqual(
    await unused.db.transaction((tx) =>
      readCreation(tx, { userId: 'u' }, 'key-1'),
    ),
    { kind: 'none' },
  );
  const invalid = fakeDb([]);
  assert.deepEqual(
    await invalid.db.transaction((tx) =>
      readCreation(tx, { userId: 'u' }, 'k\0'),
    ),
    { kind: 'none' },
  );
  assert.equal(
    invalid.statements.filter((s) => s.text.toLowerCase().includes('select'))
      .length,
    0,
  );
});

test('STY-6 the title of a story, the fallback for a blank one, and nothing for a missing story', async () => {
  const title = async (rows: Record<string, unknown>[]) =>
    readStoryTitle(fakeDb(rows).db, id(1));
  assert.equal(await title([{ title: 'A lighthouse' }]), 'A lighthouse');
  assert.equal(await title([{ title: '   ' }]), 'Untitled story');
  assert.equal(await title([]), undefined);
});

test('STY-7 the Library id of a story, and nothing for a missing story', async () => {
  const libraryId = async (rows: Record<string, unknown>[]) =>
    readStoryLibraryId(fakeDb(rows).db, id(1));
  assert.equal(await libraryId([{ libraryId: id(2) }]), id(2));
  assert.equal(await libraryId([]), undefined);
});
