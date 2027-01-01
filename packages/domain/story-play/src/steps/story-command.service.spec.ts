// Specification: what a participant's commands answer, and that only a new attempt is launched (SP-12,
// SP-15, SP-16, SP-21 to SP-23, SP-33, SP-39, SP-40, SP-41, SP-50, SP-99). What a start writes is
// proved in starting.integration.
import { ParticipantService } from '../story/participant.service.js';
import { openAccounts } from '../../test/fixtures/open-accounts.js';
import { createTurnRecords } from '@offscreen/agents/persistence';
import { StorySettingRepository } from '../story/story-setting.repository.js';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it } from 'vitest';
import type { Db } from '@offscreen/db';
import { scriptedDatabase, storedRows } from '@offscreen/db/testing';
import { createStoryServices } from '@offscreen/stories';
import { UNTITLED_STORY_TITLE } from '@offscreen/stories/schemas';
import { storyReceipt } from '@offscreen/stories/db';
import { createStorytellerServices } from '@offscreen/storyteller';
import { storyStep } from '../db/tables/progression.table.js';
import { StepAdmissionRepository } from './admission/step-admission.repository.js';
import { StepAdmissionService } from './admission/step-admission.service.js';
import { StoryCommandService } from './story-command.service.js';
import { StoryStartService } from './story-start.service.js';
import { StoryAccessService } from '../story/story-access.service.js';
import { Refused } from '../story/story-play.errors.js';
import {
  configOver,
  spendingOver,
} from '../../test/fixtures/illustration-config.js';
import {
  ATTEMPT,
  NOW,
  STORY,
  USER,
  memberRow,
  rowOf,
  serverOf,
  settingRow,
  storyRow,
} from '../../test/fixtures/illustration-fixtures.js';

const { stories, members, creation, captures, receipts } =
  createStoryServices();
const { pins } = createStorytellerServices();

/** The command service over the real services it names, and what it launched. */
function commandsOver(db: Db, launched: (entry: unknown) => void) {
  const { config } = configOver(db);
  const spending = spendingOver(config);
  const access = new StoryAccessService(
    db,
    stories,
    new ParticipantService(members, openAccounts),
    captures,
    receipts,
    new StorySettingRepository(),
  );
  const steps = new StepAdmissionService(
    access,
    new StepAdmissionRepository(() => NOW),
    createTurnRecords(db),
    spending,
    config,
  );
  const host = {
    launchAttempt: (storyId: string, attemptId: string, actorId: string) => {
      launched([storyId, attemptId, actorId]);
      return Promise.resolve();
    },
    announce: () => assert.fail('nothing is announced'),
  };
  /** No case here is about a story before it begins. */
  const unasked = () => Promise.reject(new Error('no such command here'));
  return new StoryCommandService(
    spending,
    steps,
    host,
    {
      openAnother: unasked,
      changePrompt: unasked,
      keep: unasked,
      openFirstPassage: unasked,
    },
    new StoryStartService(spending, creation, pins, steps, access, {
      find: () => undefined,
      publish: unasked,
    }),
  );
}

it('SP-12 SP-39 a malformed start and one that names a missing profile are refused, and nothing is written, launched or announced', async () => {
  const done: string[] = [];
  const { db, statements } = scriptedDatabase([
    { statement: 'from "storyteller_profile_revision"', answer: [] },
  ]);
  const commands = commandsOver(db, (launch) => done.push(String(launch)));
  const actor = { userId: USER };
  assert.deepEqual(await commands.start(actor, {}), {
    refused: 'invalid_request',
  });
  assert.equal(statements.length, 0);
  const named = {
    clientKey: 'k',
    mode: 'scripted',
    prompt: 'A lamp',
    profile: { id: STORY, revision: 2 },
  };
  assert.deepEqual(await commands.start(actor, named), {
    refused: 'profile_unavailable',
  });
  assert.ok(!statements.some(({ text }) => text.startsWith('insert')));
  assert.deepEqual(done, []);
});

const STEP = '00000000-0000-4000-8000-0000000000c1';
const earlier = {
  clientKey: 'k',
  mode: 'scripted',
  prompt: 'A lamp',
};

/** What a start answers when its client key already made the story of `earlier`. */
async function startAgain(
  request: object,
  { canPlay = true, stepExists = true } = {},
) {
  // As Stories stores it: the digest of the canonical text, its keys sorted.
  const text = JSON.stringify({
    action: 'create-story',
    actor: USER,
    input: {
      direction: earlier.prompt,
      profile: 'default',
      references: [],
      ...('starter' in request && { starter: request.starter }),
      title: UNTITLED_STORY_TITLE,
    },
    v: 2,
  });
  const receipt = rowOf(storyReceipt, {
    digest: createHash('sha256').update(text).digest('hex'),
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
        values: [STORY, 0, 1],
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
  const commands = commandsOver(db, () =>
    assert.fail('a repeated start launches nothing'),
  );
  const answer = await commands.start({ userId: USER }, request);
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
  const commands = commandsOver(db, () =>
    assert.fail('a refused start launches nothing'),
  );
  assert.deepEqual(await commands.start({ userId: USER }, earlier), {
    refused: 'profile_unavailable',
  });
  const texts = statements.map(({ text }) => text);
  assert.ok(texts.some((text) => text.startsWith('insert into "story"')));
  assert.equal(texts.at(-1), 'rollback');
  assert.ok(!texts.includes('commit'));
});

/** Commands over stubbed steps; `mayPlay` false refuses as the story lock does. */
function commandsAround(
  steps: Partial<
    ConstructorParameters<typeof StoryStartService>[3] &
      ConstructorParameters<typeof StoryCommandService>[1]
  >,
  created: Error | { storyId: string; replayed: boolean } = {
    storyId: STORY,
    replayed: false,
  },
) {
  const { db, statements } = scriptedDatabase();
  const done: unknown[] = [];
  const note = <T>(entry: unknown, answer: T) => {
    done.push(entry);
    return Promise.resolve(answer);
  };
  const spending = spendingOver(configOver(db).config);
  const allSteps = {
    openFirst: () => assert.fail('no step is opened'),
    saveFirstSetup: () => assert.fail('no starter is named'),
    findEarlierStart: () => assert.fail('the story is new'),
    continueFrom: () => assert.fail('nothing is chosen'),
    retry: () => assert.fail('nothing is retried'),
    ...steps,
  };
  const starts = new StoryStartService(
    spending,
    {
      createInTransaction: () =>
        created instanceof Error
          ? Promise.reject(created)
          : note('created', {
              kind: 'created' as const,
              configurationRevision: 1,
              ...created,
            }),
    },
    { findPin: () => note('profile', undefined) },
    allSteps,
    new StoryAccessService(
      db,
      stories,
      new ParticipantService(members, openAccounts),
      captures,
      receipts,
      new StorySettingRepository(),
    ),
    {
      find: () => undefined,
      publish: () => assert.fail('nothing is published'),
    },
  );
  const commands = new StoryCommandService(
    spending,
    allSteps,
    {
      launchAttempt: (storyId, attemptId, actorId) => {
        assert.equal(statements.at(-1)?.text, 'commit');
        return note([storyId, attemptId, actorId], undefined);
      },
      announce: () => assert.fail('nothing is announced'),
    },
    {
      openAnother: () => assert.fail('no setup is asked for'),
      changePrompt: () => assert.fail('no prompt is changed'),
      keep: () => assert.fail('no setup is kept'),
      openFirstPassage: () => assert.fail('no story begins'),
    },
    starts,
  );
  return { commands, done, note };
}

const actor = { userId: USER };

it('SP-15 SP-50 a new story gets its first step in the transaction that creates it, and its attempt is launched once that has committed', async () => {
  const opened: unknown[] = [];
  const { commands, done } = commandsAround({
    openFirst: (_funding, _actor, opening) => {
      opened.push(opening);
      return Promise.resolve({ stepId: STEP, attemptId: 'attempt' });
    },
  });
  assert.deepEqual(await commands.start(actor, earlier), {
    storyId: STORY,
    stepId: STEP,
    replayed: false,
  });
  const { mode } = earlier;
  assert.deepEqual(opened, [{ storyId: STORY, mode, inspect: false }]);
  assert.deepEqual(done, ['created', [STORY, 'attempt', USER]]);
});

it('SP-15 a fault while the story is created is raised, not answered as a refusal, and launches nothing', async () => {
  const fault = new Error('the connection was lost');
  const { commands, done } = commandsAround({}, fault);
  await assert.rejects(commands.start(actor, earlier), fault);
  assert.deepEqual(done, []);
});

const choice = { storyId: STORY, passage: 3, option: 1 };
const failed = { storyId: STORY, attemptId: ATTEMPT };

it('SP-22 SP-50 a new choice launches its attempt; the same choice again launches nothing', async () => {
  for (const [step, replayed, launched] of [
    [{ stepId: STEP, newAttemptId: ATTEMPT }, false, [[STORY, ATTEMPT, USER]]],
    [{ stepId: STEP }, true, []],
  ] as const) {
    const { commands, done } = commandsAround({
      continueFrom: () => Promise.resolve(step),
    });
    assert.deepEqual(await commands.choose(actor, choice), {
      stepId: STEP,
      replayed,
    });
    assert.deepEqual(done, launched);
  }
});

it('SP-41 SP-50 a retry launches its new attempt; the same retry again launches nothing', async () => {
  for (const [replayed, launched] of [
    [false, [[STORY, 'next', USER]]],
    [true, []],
  ] as const) {
    const next = { attemptId: 'next', replayed };
    const { commands, done } = commandsAround({
      retry: () => Promise.resolve(next),
    });
    assert.deepEqual(await commands.retry(actor, failed), next);
    assert.deepEqual(done, launched);
  }
});

it('SP-39 a malformed choice or retry touches nothing', async () => {
  const { commands, done } = commandsAround({});
  const refused = { refused: 'invalid_request' };
  assert.deepEqual(await commands.choose(actor, {}), refused);
  assert.deepEqual(await commands.retry(actor, {}), refused);
  assert.deepEqual(done, []);
});

it('SP-180 a changed Story Prompt and a kept setup are announced once saved, a refused command is not', async () => {
  const done: unknown[] = [];
  const unasked = () => assert.fail('not asked for');
  let refused = false;
  const answer = <T>(value: T) => {
    done.push('saved');
    return refused
      ? Promise.reject(new Refused({ refused: 'out_of_date' }))
      : Promise.resolve(value);
  };
  const { config } = configOver(scriptedDatabase().db);
  const spending = spendingOver(config);
  const commands = new StoryCommandService(
    {
      inTransaction: async (payer, run) => {
        const result = await spending.inTransaction(payer, run);
        done.push('committed');
        return result;
      },
    },
    {
      continueFrom: unasked,
      retry: unasked,
    },
    {
      launchAttempt: unasked,
      announce: (storyId) => {
        done.push(['announced', storyId]);
        return Promise.resolve();
      },
    },
    {
      openAnother: unasked,
      changePrompt: () => answer({ revision: 2 }),
      keep: () => answer({ setup: 1 }),
      openFirstPassage: unasked,
    },
    { save: unasked },
  );
  const change = { storyId: STORY, revision: 1, prompt: 'A river.' };
  const keep = { storyId: STORY, setup: 1, revision: 2 };
  const told = ['saved', 'committed', ['announced', STORY]];

  assert.deepEqual(await commands.changePrompt(actor, change), { revision: 2 });
  assert.deepEqual(done.splice(0), told);
  assert.deepEqual(await commands.keepSetup(actor, keep), { setup: 1 });
  assert.deepEqual(done.splice(0), told);

  refused = true;
  const outOfDate = { refused: 'out_of_date' };
  assert.deepEqual(await commands.changePrompt(actor, change), outOfDate);
  assert.deepEqual(await commands.keepSetup(actor, keep), outOfDate);
  assert.deepEqual(done, ['saved', 'committed', 'saved', 'committed']);
});

it('SP-443 a start that names a starter which is not there is refused starter_unavailable', async () => {
  const { commands } = commandsAround({});
  assert.deepEqual(
    await commands.start(
      { userId: USER },
      { ...earlier, starter: 'nobody-knows' },
    ),
    { refused: 'starter_unavailable' },
  );
});

it('SP-449 a start with a starter, sent again after the starter has gone, gives the same story and step', async () => {
  assert.deepEqual(await startAgain({ ...earlier, starter: 'gone' }), {
    storyId: STORY,
    stepId: STEP,
    replayed: true,
  });
});
