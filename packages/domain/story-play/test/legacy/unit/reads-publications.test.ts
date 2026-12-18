import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  CodecBusyError,
  CorruptContentError,
} from '@offscreen/text-versioning';
import type { Db } from '@offscreen/db';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  encodePublicationCursor,
  listPublications,
  paragraphsOf,
  passageText,
  publicationOf,
  readPublication,
  StoryReadRefusal,
} from '../../../src/legacy/reads/publications.js';
import { publicationSchema } from '../../../src/legacy/schemas/index.js';

const id = (n: number) =>
  `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const actor = { userId: 'u' };

/** Each select takes the next result, in statement order; `reads` is every select sent. */
function fakeDb(results: Record<string, unknown>[][]) {
  const queue = [...results];
  const { db, statements } = scriptedDatabase(({ text }) =>
    /^(begin|commit|rollback)/.test(text) ? [] : (queue.shift() ?? []),
  );
  return {
    db,
    reads: () =>
      statements.filter((s) => !/^(begin|commit|rollback)/.test(s.text)),
  };
}
const member = {
  id: id(9),
  userId: 'u',
  canAdmin: false,
  canRead: true,
  canPlay: true,
};
const root = { collectionId: id(8) };

test('a foreign and a missing story are one refusal, before any publication is read', async () => {
  for (const found of [[], [{ ...member, canRead: false }]]) {
    for (const read of [
      (db: Db) => listPublications(db, actor, { storyId: id(1) }),
      (db: Db) => readPublication(db, actor, { storyId: id(1), sequence: 2 }),
    ]) {
      const { db, reads } = fakeDb([found]);
      await assert.rejects(read(db), { name: 'AuthorityDenied' });
      assert.equal(reads().length, 1);
    }
  }
});

test('the foundation is never listed or served: both reads select passages only', async () => {
  const listed = fakeDb([[member], [root], []]);
  assert.deepEqual(
    await listPublications(listed.db, actor, { storyId: id(1) }),
    { kind: 'ok', publications: [] },
  );
  const listedWhere = listed.reads()[2];
  assert.ok(listedWhere);
  assert.deepEqual(listedWhere.values, [id(1), 'passage', 21]);

  const one = fakeDb([[member], [root], []]);
  assert.deepEqual(
    await readPublication(one.db, actor, { storyId: id(1), sequence: 1 }),
    { kind: 'not-available' },
  );
  const oneWhere = one.reads()[2];
  assert.ok(oneWhere);
  assert.deepEqual(oneWhere.values, [id(1), 'passage', 1]);
});

test('the cursor pages older sequences of its own story only', async () => {
  const older = fakeDb([[member], [root], []]);
  await listPublications(older.db, actor, {
    storyId: id(1),
    cursor: encodePublicationCursor(id(1), 7),
  });
  const olderWhere = older.reads()[2];
  assert.ok(olderWhere);
  assert.deepEqual(olderWhere.values, [id(1), 'passage', 7, 21]);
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
