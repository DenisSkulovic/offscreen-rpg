import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { id, profileId } from '../../test/fixtures/scripted-profiles.js';
import type { RevisionRow } from './profile.types.js';
import { RevisionRepository } from './revision.repository.js';

const revisions = new RevisionRepository();
const content = {
  name: 'n',
  description: '',
  body: 'b',
  presentation: {},
  skillVersionIds: [],
};
const headAt = (revision: number): RevisionRow => ({
  id: id(2),
  profileId,
  revision,
  name: 'n',
  description: '',
  body: 'b',
  bodySha256: '',
  presentation: {},
  createdBy: 'alice',
  createdAt: '',
});

test('STL-34 the revision number after the head is the next one, 1 without a head, and never wraps', async () => {
  for (const [head, next] of [
    [undefined, 1],
    [headAt(1), 2],
    [headAt(2_147_483_646), 2_147_483_647],
  ] as const) {
    const { db } = scriptedDatabase([
      {
        statement: 'insert into "storyteller_profile_revision" ',
        values: [profileId, next],
      },
    ]);
    await db.transaction((tx) =>
      revisions.append(tx, { profileId, head, content, createdBy: 'alice' }),
    );
  }
  const { db } = scriptedDatabase();
  await assert.rejects(
    db.transaction((tx) =>
      revisions.append(tx, {
        profileId,
        head: headAt(2_147_483_647),
        content,
        createdBy: 'alice',
      }),
    ),
    /counter exhausted/,
  );
});

test('STL-44 no skill asks the database nothing', async () => {
  const { db, queries } = scriptedDatabase();
  await db.transaction(async (tx) => {
    assert.deepEqual(await revisions.listSkillNames(tx, []), []);
    assert.deepEqual(await revisions.groupSkillIds(tx, []), new Map());
  });
  assert.deepEqual(queries(), []);
});

test('STL-13 STL-21 skill ids come sorted per revision, and a revision without any has an empty list', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "storyteller_profile_revision_skill"',
      values: ['a', 'b'],
      answer: [
        { revisionId: 'a', id: '2' },
        { revisionId: 'a', id: '1' },
      ],
    },
  ]);
  await db.transaction(async (tx) => {
    assert.deepEqual(
      await revisions.groupSkillIds(tx, ['a', 'b']),
      new Map([
        ['a', ['1', '2']],
        ['b', []],
      ]),
    );
  });
});
