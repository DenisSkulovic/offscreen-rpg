// Specification: Story Play as its host composes it. A notice of another process reaches the
// developer's change stream (SP-180, SP-148), only development has inspection (SP-140), and a read
// that needs no story answers without one: the start offer (SP-200) and an illustration that has no
// valid address (SP-217).
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { it, vi } from 'vitest';
import { scriptedDatabase, storedRow, storedRows } from '@offscreen/db/testing';
import { story, storyConfiguration } from '@offscreen/stories/db';
import { storytellerProfileRevision } from '@offscreen/storyteller/db';
import {
  createSharedServices,
  createStoryPlay,
} from '../../src/story-play.module.js';
import { InspectionService } from '../../src/watching/inspection/inspection.service.js';
import type { NoticeSource } from '../../src/watching/progress/notice.rules.js';
import { configOver } from '../fixtures/illustration-config.js';

type Listener = Parameters<NoticeSource['subscribePattern']>[1];

const STORY = '3f2a9c1e-5b7d-4e8a-9c3b-1d2e3f4a5b6c';
const ACTOR = { userId: 'user-1' };

/** Story Play over a database that answers no statement. */
function composed(deployment: 'development' | 'release' = 'development') {
  const { config } = configOver(scriptedDatabase([]).db, { deployment });
  return { play: createStoryPlay(config), config };
}

it("SP-180, SP-148 another process's notice, and a reconnect, reach the change stream", async () => {
  const { play } = composed();
  const { inspection } = play;
  assert.ok(inspection instanceof InspectionService);
  const told: string[] = [];
  vi.spyOn(inspection, 'announce').mockImplementation(
    (storyId) => void told.push(storyId),
  );
  vi.spyOn(inspection, 'announceAll').mockImplementation(
    () => void told.push('every story'),
  );
  const listeners: Listener[] = [];
  await play.receiveNotices({
    subscribePattern: (_pattern, listener) => {
      listeners.push(listener);
      return Promise.resolve(() => Promise.resolve());
    },
  });
  listeners[0]?.('1', `story:${STORY}:hint`);
  listeners[0]?.(undefined, undefined);
  assert.deepEqual(told, [STORY, 'every story']);
});

it('SP-140 a release has no inspection at all', () => {
  assert.equal(composed('release').play.inspection, null);
});

it('SP-200 a start offer of a value that is no mode is refused, and nothing is read from the database', async () => {
  const { play } = composed();
  assert.deepEqual(await play.reading.readStartOffer(ACTOR, 'dreamed'), {
    refused: 'invalid_request',
  });
});

it('SP-217 an illustration without a valid address is not found', async () => {
  const { play } = composed();
  const address = { storyId: 'not a story', passage: 0, offer: 1 };
  assert.deepEqual(await play.illustrations.readImage(ACTOR, address), {
    refused: 'not_found',
  });
});

it('SP-344 what Model Execution logs is written through the logger the host gives', async () => {
  const logger = { warn: vi.fn(), error: vi.fn() };
  const { modelExecution } = createSharedServices(
    configOver(scriptedDatabase([]).db, { logger }).config,
  );

  // Usage holds no such attempt, so the early record is refused and logged (MEX-108).
  await modelExecution.budget.recordEffect('attempt-1', 'gen-1');

  assert.deepEqual(logger.error.mock.calls, [
    [
      { usageAttemptId: 'attempt-1' },
      'model call early provider id not recorded',
    ],
  ]);
});

/** A read of one built-in storyteller, answered as often as `times`. */
function builtinRead(times: number) {
  return scriptedDatabase([
    {
      statement: 'inner join "storyteller_profile"',
      times,
      answer: storedRows([
        {
          ...storedRow(storytellerProfileRevision, {
            id: STORY,
            body: 'Write.',
            body_sha256: createHash('sha256').update('Write.').digest('hex'),
            presentation: {},
          }),
          kind: 'builtin',
        },
      ]),
    },
    { statement: 'from "storyteller_profile_revision_skill"', times },
  ]);
}

it.each([
  { cache: 'on', reads: 1 },
  { cache: 'off', reads: 2 },
])(
  'SP-239 a built-in storyteller read twice is $reads read of the database with the cache $cache',
  async ({ cache, reads }) => {
    const { db } = builtinRead(reads);
    const { profiles } = createSharedServices(
      configOver(db, { cacheBuiltinStorytellers: cache === 'on' }).config,
    );
    const pin = { profileId: STORY, revisionId: STORY };

    const first = await profiles.readRevision(db, pin);
    const second = await profiles.readRevision(db, pin);

    assert.equal(first.body, 'Write.');
    assert.deepEqual(second, first);
  },
);

it('SP-239 a step’s settings read the storyteller through the instance every other service uses', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "story" where',
      answer: storedRows([
        storedRow(story, {
          current_configuration_revision: 1,
          managed_collection_id: STORY,
        }),
      ]),
    },
    {
      statement: 'from "story_configuration" where',
      answer: storedRows([
        storedRow(storyConfiguration, { direction: '"Begin."' }),
      ]),
    },
  ]);
  const { stories, profiles } = createSharedServices(configOver(db).config);
  const read = new Error('read through the shared instance');
  vi.spyOn(profiles, 'readRevision').mockRejectedValue(read);

  await assert.rejects(
    db.transaction((tx) => stories.captures.readForAdmission(tx, STORY)),
    read,
  );
});
