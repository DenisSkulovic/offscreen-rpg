import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { SQL } from 'drizzle-orm';
import { PgDialect } from 'drizzle-orm/pg-core';
import {
  CodecBusyError,
  CorruptContentError,
} from '@offscreen/text-versioning';
import type { Db } from '@offscreen/db';
import {
  encodePublicationCursor,
  listPublications,
  paragraphsOf,
  passageText,
  publicationOf,
  readPublication,
  StoryReadRefusal,
} from '../../src/reads/publications.js';
import { publicationSchema } from '../../src/schemas/index.js';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const actor = { userId: 'u' };

/** Each awaited select takes the next result; `wheres` records every filter in order. */
function fakeDb(results: unknown[][]) {
  const wheres: SQL[] = [];
  const select = () => {
    const query = {
      from: () => query,
      where: (where: SQL) => (wheres.push(where), query),
      orderBy: () => query,
      limit: () => query,
      for: () => query,
      then: (resolve: (rows: unknown[]) => unknown) =>
        resolve(results.shift() ?? []),
    };
    return query;
  };
  const db = {
    transaction: (run: (tx: unknown) => unknown) => run({ select }),
  } as unknown as Db;
  return { db, wheres };
}
const member = { id: id(9), canAdmin: false, canRead: true, canPlay: true };
const root = { collectionId: id(8) };
const params = (where: SQL) => new PgDialect().sqlToQuery(where).params;

test('a foreign and a missing story are one refusal, before any publication is read', async () => {
  for (const found of [[], [{ ...member, canRead: false }]]) {
    for (const read of [
      (db: Db) => listPublications(db, actor, { storyId: id(1) }),
      (db: Db) => readPublication(db, actor, { storyId: id(1), sequence: 2 }),
    ]) {
      const { db, wheres } = fakeDb([found]);
      await assert.rejects(read(db), { name: 'AuthorityDenied' });
      assert.equal(wheres.length, 1);
    }
  }
});

test('the foundation is never listed or served: both reads select passages only', async () => {
  const listed = fakeDb([[member], [root], []]);
  assert.deepEqual(
    await listPublications(listed.db, actor, { storyId: id(1) }),
    { kind: 'ok', publications: [] },
  );
  const listedWhere = listed.wheres[2];
  assert.ok(listedWhere);
  assert.deepEqual(params(listedWhere), [id(1), 'passage']);

  const one = fakeDb([[member], [root], []]);
  assert.deepEqual(
    await readPublication(one.db, actor, { storyId: id(1), sequence: 1 }),
    { kind: 'not-available' },
  );
  const oneWhere = one.wheres[2];
  assert.ok(oneWhere);
  assert.deepEqual(params(oneWhere), [id(1), 'passage', 1]);
});

test('the cursor pages older sequences of its own story only', async () => {
  const older = fakeDb([[member], [root], []]);
  await listPublications(older.db, actor, {
    storyId: id(1),
    cursor: encodePublicationCursor(id(1), 7),
  });
  const olderWhere = older.wheres[2];
  assert.ok(olderWhere);
  assert.deepEqual(params(olderWhere), [id(1), 'passage', 7]);
  for (const cursor of [encodePublicationCursor(id(2), 7), 'junk']) {
    assert.deepEqual(
      await listPublications(fakeDb([[member], [root]]).db, actor, {
        storyId: id(1),
        cursor,
      }),
      { kind: 'invalid-cursor' },
    );
  }
});

test('an erased or corrupt body is content_unavailable and a busy codec content_busy', async () => {
  await assert.rejects(
    passageText(() => Promise.resolve({ kind: 'not-available' })),
    { code: 'content_unavailable' },
  );
  await assert.rejects(
    passageText(() =>
      Promise.reject(
        new CorruptContentError('chain does not end in a full frame'),
      ),
    ),
    { code: 'content_unavailable' },
  );
  await assert.rejects(
    passageText(() => Promise.reject(new CodecBusyError())),
    (error) =>
      error instanceof StoryReadRefusal && error.code === 'content_busy',
  );
});

test('the DTO numbers paragraphs and intentions and drops the private intent', () => {
  const dto = publicationOf(
    {
      id: id(3),
      sequence: 2,
      passageOrdinal: 1,
      offeredIntentions: [
        { label: 'Wait', intent: 'private one' },
        { label: 'Go', intent: 'private two' },
      ],
    },
    'First line\nsame block.\n\n \n  Indented.\n',
  );
  assert.deepEqual(publicationSchema.parse(dto), dto);
  assert.deepEqual(dto.offeredIntentions, [
    { ordinal: 0, label: 'Wait' },
    { ordinal: 1, label: 'Go' },
  ]);
  assert.deepEqual(dto.paragraphs, [
    { id: `${id(3)}:1`, text: 'First line\nsame block.' },
    { id: `${id(3)}:2`, text: '  Indented.' },
  ]);
  assert.doesNotMatch(JSON.stringify(dto), /private/);
  assert.deepEqual(
    paragraphsOf(id(3), 'a\r\n\r\nb').map((p) => p.text),
    ['a', 'b'],
  );
});
