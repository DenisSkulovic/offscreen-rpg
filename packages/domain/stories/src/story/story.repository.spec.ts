import assert from 'node:assert/strict';
import { test } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { id, steps } from '../../test/fixtures/scripted.js';
import { StoryRepository } from './story.repository.js';

test('STY-13 STY-24 a new root is written active at revision 1, then its owner with all three capabilities', async () => {
  const { db, statements } = scriptedDatabase([
    {
      statement: 'insert into "story" ',
      values: [id(1), 'A story', 'active', id(2), 1],
      times: 1,
    },
    {
      statement: 'insert into "story_member"',
      values: [id(1), 'alice', true],
      times: 1,
    },
  ]);
  await db.transaction((tx) =>
    new StoryRepository().insert(
      tx,
      { id: id(1), title: 'A story', managedCollectionId: id(2) },
      'alice',
    ),
  );
  assert.deepEqual(steps(statements), [
    'begin',
    'insert story',
    'insert story_member',
    'commit',
  ]);
  assert.deepEqual(
    statements[2]?.values.filter((value) => typeof value === 'boolean'),
    [true, true, true],
  );
});
