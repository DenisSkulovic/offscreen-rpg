// Specification: what a command before the story begins reads, writes and admits (SP-364, SP-367
// to SP-369, SP-379, SP-381, SP-382). What the database and the locks decide is proved in setup.integration.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import {
  spendingOver,
  configOver,
} from '../../test/fixtures/illustration-config.js';
import { StorySetupService } from './story-setup.service.js';

type Parts = ConstructorParameters<typeof StorySetupService>;

const STORY = '00000000-0000-4000-8000-000000000001';
const STEP = '00000000-0000-4000-8000-0000000000c1';
const actor = { userId: 'user-1' };

/** The service over a story with setup 1, written for revision 1, whose prompt is now that of 2. */
function setupOver(
  atHand: string,
  records: Partial<Parts[2]> = {},
  configurations: Partial<Parts[3]> = {},
) {
  const done: string[] = [];
  const note = <T>(entry: string, answer: T) => {
    done.push(entry);
    return Promise.resolve(answer);
  };
  const unasked = () => assert.fail('not asked for');
  const service = new StorySetupService(
    {
      lockForPlay: () => note('locked', undefined),
      readConfiguration: (_tx, _storyId, revision) =>
        Promise.resolve({
          storyId: STORY,
          configurationRevision: revision ?? 2,
          direction: revision === 1 ? 'A lamp.' : 'A river.',
          libraryId: STORY,
          references: [],
          profile: {
            profileId: STORY,
            revisionId: STORY,
            revision: 1,
            body: 'Tell it.',
            skillVersionIds: [],
          },
          storytellerPrompt: null,
        }),
      readSetupPrompts: () =>
        Promise.resolve({
          current: { revision: 2, prompt: 'A river.' },
          written: { revision: 1, prompt: 'A lamp.' },
        }),
      readMode: () => Promise.resolve('scripted'),
    },
    {
      findOpeningStep: () => Promise.resolve(undefined),
      findCurrentSetup: () =>
        Promise.resolve({
          number: 1,
          writtenRevision: 1,
          keptForRevision: null,
        }),
      openSetup: unasked,
      openAfterSetup: unasked,
      readPolicy: () => ({
        cap: '1',
        steps: 1,
        toolCalls: 1,
        tokens: 1,
        deadlineMs: 1,
      }),
    },
    {
      findStepNumber: () => Promise.resolve(1),
      findStepId: () => Promise.resolve(undefined),
      isBeingWritten: () => Promise.resolve(false),
      findKeptRevision: () => Promise.resolve(null),
      saveKeptRevision: (_tx, _storyId, number, revision) =>
        note(`kept ${String(number)} for ${String(revision)}`, undefined),
      ...records,
    },
    { changeDirection: unasked, ...configurations },
    {
      readAtHandWithin: () =>
        Promise.resolve([{ path: 'world.md', text: atHand }]),
    },
  );
  const { db } = scriptedDatabase();
  const spending = spendingOver(configOver(db).config);
  return { service, spending, done };
}

it('SP-382 SP-367 an open decision is closed under the story lock, by the revision seen', async () => {
  const { service, spending, done } = setupOver('A short note.');

  const answer = await spending.inTransaction(actor, ({ tx }) =>
    service.keep(tx, actor, { storyId: STORY, setup: 1, revision: 2 }),
  );

  assert.deepEqual(answer, { setup: 1 });
  assert.deepEqual(done, ['locked', 'kept 1 for 2']);
});

it('SP-381 a setup whose documents at hand no longer fit is refused and not kept', async () => {
  const { service, spending, done } = setupOver('x'.repeat(100_000));

  const answer = await spending.inTransaction(actor, ({ tx }) =>
    service.keep(tx, actor, { storyId: STORY, setup: 1, revision: 2 }),
  );

  assert.deepEqual(answer, { refused: 'setup_too_large' });
  assert.deepEqual(done, ['locked']);
});

it('SP-369 another setup asked for again is answered with the step that followed, and nothing is admitted', async () => {
  const { service, spending } = setupOver('', {
    findStepId: (_tx, _storyId, number) =>
      Promise.resolve(number === 2 ? STEP : undefined),
  });

  const answer = await spending.inTransaction(actor, (funding) =>
    service.openAnother(funding, actor, {
      storyId: STORY,
      stepId: STORY,
      revision: 1,
    }),
  );

  assert.deepEqual(answer, { stepId: STEP });
});

it('SP-364 SP-368 SP-379 a paid command that names an older Story Prompt is refused under the lock, and admits nothing', async () => {
  const { service, spending, done } = setupOver('');
  const stale = { storyId: STORY, revision: 1 };

  for (const answer of [
    await spending.inTransaction(actor, (funding) =>
      service.openAnother(funding, actor, { ...stale, stepId: STORY }),
    ),
    await spending.inTransaction(actor, (funding) =>
      service.openFirstPassage(funding, actor, { ...stale, setup: 1 }),
    ),
  ]) {
    assert.deepEqual(answer, { refused: 'out_of_date' });
  }
  assert.deepEqual(done, ['locked', 'locked']);
});

it('SP-480 a changed Story Prompt that Stories no longer takes gets not_found', async () => {
  const { service, spending } = setupOver(
    '',
    {},
    {
      changeDirection: () => Promise.resolve({ kind: 'not-available' }),
    },
  );

  const answer = await spending.inTransaction(actor, ({ tx }) =>
    service.changePrompt(tx, actor, {
      storyId: STORY,
      revision: 2,
      prompt: 'Another beginning.',
    }),
  );

  assert.deepEqual(answer, { refused: 'not_found' });
});
