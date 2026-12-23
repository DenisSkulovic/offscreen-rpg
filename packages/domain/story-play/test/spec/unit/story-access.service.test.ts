// Specification: who may read and play a story (SP-33, SP-99). Stories is stubbed.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { createStoryServices } from '@offscreen/stories';
import { StoryAccessService } from '../../../src/story/story-access.service.js';
import {
  STORY,
  USER,
  memberRow,
  serverOf,
  storyRow,
} from './illustration-fixtures.js';

const { stories, members } = createStoryServices();
const actor = { userId: USER };

function accessOver(canPlay: boolean, exists = true) {
  const { db } = serverOf({
    story: exists ? [storyRow()] : [],
    story_member: [memberRow(canPlay)],
  });
  return new StoryAccessService(db, stories, members);
}

it('SP-99 a member reads, and plays only with the play capability', async () => {
  for (const canPlay of [true, false]) {
    const access = accessOver(canPlay);
    await access.inTransaction(async (tx) => {
      assert.equal(await access.mayRead(tx, actor, STORY), true);
      assert.equal(await access.mayPlay(tx, actor, STORY), canPlay);
    });
  }
});

it('SP-33 SP-99 a missing story and a person who may not play are refused alike', async () => {
  for (const access of [accessOver(true, false), accessOver(false)]) {
    await assert.rejects(
      access.inTransaction((tx) => access.lockForPlay(tx, actor, STORY)),
      { name: 'Refused', message: 'not_found' },
    );
  }
  const access = accessOver(true);
  await access.inTransaction((tx) => access.lockForPlay(tx, actor, STORY));
});

it('SP-33 a read runs in one repeatable read snapshot', async () => {
  const { db, statements } = scriptedDatabase();
  const access = new StoryAccessService(db, stories, members);
  await access.inSnapshot(() => Promise.resolve());
  assert.ok(statements.some(({ text }) => /repeatable read/i.test(text)));
});

it('SP-99 a failed membership read is an error, never the answer that the story is not there', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "story_member"',
      answer: new Error('connection lost'),
    },
  ]);
  const access = new StoryAccessService(db, stories, members);
  for (const check of ['mayRead', 'mayPlay'] as const) {
    await assert.rejects(
      access.inTransaction((tx) => access[check](tx, actor, STORY)),
    );
  }
});
