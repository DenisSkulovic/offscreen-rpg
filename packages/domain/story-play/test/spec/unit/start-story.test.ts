// Specification: what a start answers: it is refused (SP-12, SP-39), it was made before (SP-16,
// SP-99), or its story is new (SP-15). What a new start writes is proved in starting.integration.
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase, storedRows } from '@offscreen/db/testing';
import { UNTITLED_STORY_TITLE } from '@offscreen/stories/schemas';
import { storyReceipt } from '@offscreen/stories/db';
import { storyStep } from '../../../src/db/tables/progression.js';
import { SpendingService } from '../../../src/spending/spending.service.js';
import { StartStoryService } from '../../../src/starting-a-story/start-story.service.js';
import { createStoryPlayServices } from '../../../src/story-play.module.js';
import { configOver } from './illustration-config.js';
import {
  STORY,
  USER,
  memberRow,
  rowOf,
  serverOf,
  settingRow,
  storyRow,
} from './illustration-fixtures.js';

it('SP-12 SP-39 a malformed start and one that names a missing profile are refused, and nothing is written, launched or announced', async () => {
  const done: string[] = [];
  const { db, statements } = scriptedDatabase([
    { statement: 'from "storyteller_profile_revision"', answer: [] },
  ]);
  const { config } = configOver(db, {
    notify: (storyId) => void done.push(storyId),
  });
  const { startStory } = createStoryPlayServices({
    ...config,
    startAttempt: (attemptId) => {
      done.push(attemptId);
      return Promise.resolve();
    },
  });
  const actor = { userId: USER };
  assert.deepEqual(await startStory.start(actor, {}), {
    refused: 'invalid_input',
  });
  assert.equal(statements.length, 0);
  const named = {
    clientKey: 'k',
    mode: 'scripted',
    maximum: '1000',
    prompt: 'A lamp',
    profile: { id: STORY, revision: 2 },
  };
  assert.deepEqual(await startStory.start(actor, named), {
    refused: 'profile_unavailable',
  });
  assert.ok(!statements.some(({ text }) => text.startsWith('insert')));
  assert.deepEqual(done, []);
});

const STEP = '00000000-0000-4000-8000-0000000000c1';
const earlier = {
  clientKey: 'k',
  mode: 'scripted',
  maximum: '1000',
  prompt: 'A lamp',
};

/** What a start answers when its client key already made the story of `earlier`. */
async function startAgain(
  request: object,
  { canPlay = true, stepExists = true } = {},
) {
  const intent = JSON.stringify({
    v: 2,
    input: {
      title: UNTITLED_STORY_TITLE,
      profile: 'default',
      direction: earlier.prompt,
      references: [],
    },
  });
  const receipt = rowOf(storyReceipt, {
    intent,
    digest: '',
    story_id: STORY,
    result_configuration_revision: 1,
  });
  const { db, statements } = serverOf(
    {
      story: [storyRow()],
      story_member: [memberRow(canPlay)],
      story_setting: [settingRow()],
    },
    [
      {
        statement: 'from "story_receipt"',
        values: [USER, 'k'],
        answer: storedRows([receipt]),
      },
      {
        statement: 'from "story_step" where ("story_step"."story_id" = $1',
        values: [STORY, 0],
        answer: storedRows(stepExists ? [rowOf(storyStep, { id: STEP })] : []),
        optional: true,
      },
      {
        statement: 'from "storyteller_profile_revision"',
        answer: [{ id: STEP }],
        optional: true,
      },
    ],
  );
  const { config } = configOver(db, {
    notify: () => assert.fail('a repeated start announces nothing'),
  });
  const { startStory } = createStoryPlayServices({
    ...config,
    startAttempt: () => assert.fail('a repeated start launches nothing'),
  });
  const answer = await startStory.start({ userId: USER }, request);
  assert.ok(!statements.some(({ text }) => text.startsWith('insert')));
  return answer;
}

it('SP-16 a start made before is answered with its story and step, and writes, launches and announces nothing', async () => {
  const again = { storyId: STORY, stepId: STEP, replayed: true };
  assert.deepEqual(await startAgain(earlier), again);
  assert.deepEqual(await startAgain(earlier, { stepExists: false }), {
    ...again,
    stepId: null,
  });
});

it('SP-16 SP-99 a start under a used key that asks for something else is a conflict, and one by a participant who may no longer play is not found', async () => {
  for (const other of [
    { prompt: 'A road' },
    { mode: 'live' },
    {
      profile: { id: STORY, revision: 1 },
      storytellerPrompt: 'Speak like a pirate.',
    },
  ]) {
    assert.deepEqual(await startAgain({ ...earlier, ...other }), {
      refused: 'start_conflict',
    });
  }
  assert.deepEqual(await startAgain(earlier, { canPlay: false }), {
    refused: 'not_found',
  });
});

it('SP-12 SP-39 a creation Stories gives up halfway is rolled back and answered with why, and nothing is launched or announced', async () => {
  const { db, statements } = scriptedDatabase([
    { statement: 'from "story_receipt"', values: [USER, 'k'], answer: [] },
    {
      statement: 'insert into "document_collection"',
      values: [USER],
      answer: [{ id: STORY }],
    },
    { statement: 'insert into', optional: true },
    { statement: 'select', answer: [], optional: true },
  ]);
  const { config } = configOver(db, {
    notify: () => assert.fail('a refused start announces nothing'),
  });
  const { startStory } = createStoryPlayServices({
    ...config,
    startAttempt: () => assert.fail('a refused start launches nothing'),
  });
  assert.deepEqual(await startStory.start({ userId: USER }, earlier), {
    refused: 'profile_unavailable',
  });
  const texts = statements.map(({ text }) => text);
  assert.ok(texts.some((text) => text.startsWith('insert into "story"')));
  assert.equal(texts.at(-1), 'rollback');
  assert.ok(!texts.includes('commit'));
});

it('SP-15 SP-50 a new story gets its opening step in the transaction that creates it, and its attempt is launched once that has committed', async () => {
  const { db, statements } = scriptedDatabase();
  const { config } = configOver(db);
  const done: unknown[] = [];
  const note = <T>(step: unknown, answer: T) => {
    done.push(step);
    return Promise.resolve(answer);
  };
  const service = new StartStoryService(
    new SpendingService(db, config.usage),
    {
      findProfile: () => note('profile', 'default'),
      create: () => note('created', { storyId: STORY, replayed: false }),
    },
    {
      findEarlier: () => assert.fail('the story is new'),
      open: (_funding, _actor, opening) =>
        note(opening, { stepId: STEP, attemptId: 'attempt' }),
    },
    {
      launch: (storyId, attemptId) => {
        assert.equal(statements.at(-1)?.text, 'commit');
        return note([storyId, attemptId], undefined);
      },
    },
  );
  assert.deepEqual(await service.start({ userId: USER }, earlier), {
    storyId: STORY,
    stepId: STEP,
    replayed: false,
  });
  const { mode, maximum } = earlier;
  assert.deepEqual(done, [
    'profile',
    'created',
    { storyId: STORY, mode, inspect: false, maximum },
    [STORY, 'attempt'],
  ]);
});
