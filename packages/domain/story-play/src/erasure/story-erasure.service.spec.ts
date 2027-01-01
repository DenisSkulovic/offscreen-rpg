// Specification: a story's end (SP-130, SP-131, SP-204). The story is locked, each content erased in
// order inside the attempts' transaction, and the change announced once that has committed. What the
// attempts' transaction settles and closes is AttemptService's specification.
import { ParticipantService } from '../story/participant.service.js';
import { openAccounts } from '../../test/fixtures/open-accounts.js';
import { StorySettingRepository } from '../story/story-setting.repository.js';
import assert from 'node:assert/strict';
import { it } from 'vitest';
import type { Tx } from '@offscreen/db';
import { createStoryServices } from '@offscreen/stories';
import { StoryErasureService } from './story-erasure.service.js';
import { StoryAccessService } from '../story/story-access.service.js';
import {
  STORY,
  serverOf,
  storyRow,
} from '../../test/fixtures/illustration-fixtures.js';

const { stories, members, captures, receipts } = createStoryServices();

const LIBRARY = '00000000-0000-4000-8000-0000000000b1';

function erasureOver(
  given: { gone?: boolean; refuse?: Error; inUse?: boolean } = {},
) {
  const done: string[] = [];
  const { db, statements } = serverOf({
    story: given.gone ? [] : [storyRow({ managed_collection_id: LIBRARY })],
  });
  const opened: Tx[] = [];
  const content = (name: string) => ({
    eraseScope: (tx: Tx, storyId: string) => {
      assert.equal(tx, opened[0]);
      done.push(`erase ${name} ${storyId}`);
      return Promise.resolve();
    },
  });
  const service = new StoryErasureService(
    new StoryAccessService(
      db,
      stories,
      new ParticipantService(members, openAccounts),
      captures,
      receipts,
      new StorySettingRepository(),
    ),
    {
      failAllOfStory: async (storyId, { eraseContent, eraseLibrary }) => {
        await db.transaction(async (tx) => {
          opened.push(tx);
          const exists = await eraseContent(tx);
          done.push(`begin ${String(exists)}`);
          if (exists) {
            done.push('attempts ended');
            await eraseLibrary(tx);
          }
          if (given.refuse) {
            throw given.refuse;
          }
        });
        done.push(`committed ${storyId}`);
      },
    },
    {
      announce: (storyId) => {
        done.push(`announce ${storyId}`);
        return Promise.resolve();
      },
    },
    [content('texts'), content('illustrations')],
    {
      eraseContent: (tx, libraryId) => {
        assert.equal(tx, opened[0]);
        done.push(`erase Library ${libraryId}`);
        return Promise.resolve({ kind: given.inUse ? 'in_use' : 'erased' });
      },
    },
  );
  const locks = () => statements.filter((s) => s.text.includes('from "story"'));
  return { done, locks, erase: () => service.erase(STORY) };
}

it('SP-130 SP-131 SP-176 the story is locked first, each content erased in order, the Library after the attempts, and the change announced after the commit', async () => {
  const { done, locks, erase } = erasureOver();
  await erase();
  assert.equal(locks().length, 2);
  assert.deepEqual(done, [
    `erase texts ${STORY}`,
    `erase illustrations ${STORY}`,
    'begin true',
    'attempts ended',
    `erase Library ${LIBRARY}`,
    `committed ${STORY}`,
    `announce ${STORY}`,
  ]);
});

it('SP-131 a story that is gone has nothing erased, and is still announced', async () => {
  const { done, erase } = erasureOver({ gone: true });
  await erase();
  assert.deepEqual(done, [
    'begin false',
    `committed ${STORY}`,
    `announce ${STORY}`,
  ]);
});

it('SP-131 an erasure that cannot be recorded announces nothing', async () => {
  const refusal = new Error('the erasure was not recorded: refused');
  const { done, erase } = erasureOver({ refuse: refusal });
  await assert.rejects(erase(), refusal);
  assert.ok(!done.some((step) => step.startsWith('announce')));
});

it('SP-479 SP-131 a Library that is still referred to refuses the erasure', async () => {
  const { done, erase } = erasureOver({ inUse: true });
  await assert.rejects(erase(), /Library/);
  assert.ok(!done.some((step) => step.startsWith('committed')));
});
