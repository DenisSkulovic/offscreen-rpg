import assert from 'node:assert/strict';
import { test } from 'vitest';
import {
  scriptedDatabase,
  storedRow,
  storedRows,
  type ExpectedStatement,
} from '@offscreen/db/testing';
import { id, root, steps, storyId } from '../../test/fixtures/scripted.js';
import { story, storyConfiguration } from '../db/stories.table.js';
import { StoryRepository } from '../story/story.repository.js';
import { AdmissionCaptureService } from './admission-capture.service.js';
import { ConfigurationRepository } from './configuration.repository.js';

const pinned: unknown[] = [];
const service = new AdmissionCaptureService(
  new StoryRepository(),
  new ConfigurationRepository(),
  {
    readRevision: (_, pin) => {
      pinned.push(pin);
      return Promise.resolve({
        ...pin,
        revision: 6,
        name: 'Novelist',
        description: '',
        body: 'Write.',
        bodySha256: 'h',
        presentation: {},
        skillVersionIds: [id(20), id(21)],
      });
    },
  },
);

const storyRoot: ExpectedStatement = {
  statement: 'from "story" where',
  values: [storyId],
  answer: storedRows([
    storedRow(story, {
      current_configuration_revision: 3,
      managed_collection_id: id(2),
    }),
  ]),
};
const configuration = (
  revision: number,
  prompt: string | null = 'Like a pirate.',
): ExpectedStatement => ({
  statement: 'from "story_configuration" where',
  values: [storyId, revision],
  answer: storedRows([
    storedRow(storyConfiguration, {
      profile_id: id(4),
      profile_revision_id: id(5),
      direction: '"Begin\\u0000."',
      storyteller_prompt: prompt,
    }),
  ]),
});
const references = (revision: number): ExpectedStatement => ({
  statement: 'order by "story_configuration_reference"."alias" asc',
  values: [storyId, revision],
  answer: [{ collectionId: id(9), edition: 0, alias: 'the-bell' }],
});

test('STY-23 STY-45 STY-46 a capture is the current revision exactly, with the pinned profile’s body and skills and each adoption identity', async () => {
  pinned.length = 0;
  const { db, statements } = scriptedDatabase([
    storyRoot,
    configuration(3),
    references(3),
  ]);
  assert.deepEqual(
    await db.transaction((tx) => service.readForAdmission(tx, storyId)),
    {
      storyId,
      libraryId: id(2),
      configurationRevision: 3,
      direction: 'Begin\0.',
      storytellerPrompt: 'Like a pirate.',
      profile: {
        profileId: id(4),
        revisionId: id(5),
        revision: 6,
        body: 'Write.',
        skillVersionIds: [id(20), id(21)],
      },
      references: [
        {
          collectionId: id(9),
          edition: 0,
          alias: 'the-bell',
          adoptionId: `${id(9)}@0`,
        },
      ],
    },
  );
  assert.deepEqual(pinned, [{ profileId: id(4), revisionId: id(5) }]);
  // It takes no lock: the caller already holds the story.
  assert.deepEqual(steps(statements), [
    'begin',
    'select story',
    'select story_configuration',
    'select story_configuration_reference',
    'commit',
  ]);
});

test('STY-23 an admitted revision is captured as it was, with no storyteller prompt when it has none', async () => {
  const { db } = scriptedDatabase([
    storyRoot,
    configuration(1, null),
    references(1),
  ]);
  const capture = await db.transaction((tx) =>
    service.readForAdmission(tx, storyId, 1),
  );
  assert.equal(capture.configurationRevision, 1);
  assert.equal(capture.storytellerPrompt, null);
});

test('STY-58 a missing story or revision is an integrity failure, never a result', async () => {
  for (const [facts, message] of [
    [[root()], 'story not found'],
    [
      [
        storyRoot,
        { statement: 'from "story_configuration" where', values: [storyId, 3] },
      ],
      'story configuration missing',
    ],
  ] as const) {
    const { db } = scriptedDatabase(facts);
    await assert.rejects(
      db.transaction((tx) => service.readForAdmission(tx, storyId)),
      { message },
    );
  }
});
