import assert from 'node:assert/strict';
import { test } from 'vitest';
import { scriptedDatabase, type Statement } from '@offscreen/db/testing';
import { id, steps } from '../../test/fixtures/scripted.js';
import { ConfigurationRepository } from './configuration.repository.js';

test('STY-9 STY-46 a configuration revision is written with its direction encoded and its storyteller prompt exactly, or with none', async () => {
  const written: Statement[] = [];
  const { db, statements } = scriptedDatabase([
    {
      statement: 'insert into "story_configuration" ',
      values: [id(3), '"go"'],
      times: 2,
      answer: (statement) => {
        written.push(statement);
        return [];
      },
    },
    {
      statement: 'insert into "story_configuration_reference"',
      values: [id(11), 'lore'],
      times: 1,
    },
  ]);
  const revision = {
    storyId: id(3),
    revision: 1,
    profileId: id(1),
    profileRevisionId: id(2),
    direction: 'go',
  };
  await db.transaction(async (tx) => {
    await new ConfigurationRepository().insert(tx, {
      ...revision,
      storytellerPrompt: ' Speak like a pirate.\n',
      references: [{ collectionId: id(11), edition: 0, alias: 'lore' }],
    });
    await new ConfigurationRepository().insert(tx, {
      ...revision,
      storytellerPrompt: null,
      references: [],
    });
  });
  assert.ok(written[0]?.values.includes(' Speak like a pirate.\n'));
  assert.ok(!written[1]?.values.includes(' Speak like a pirate.\n'));
  // No reference rows are written for a revision without references.
  assert.deepEqual(steps(statements), [
    'begin',
    'insert story_configuration',
    'insert story_configuration_reference',
    'insert story_configuration',
    'commit',
  ]);
});

test('STY-21 STY-45 the references a save carries are keyed by collection with their edition and alias', async () => {
  const { db } = scriptedDatabase([
    {
      statement: 'from "story_configuration_reference"',
      values: [id(3), 2],
      answer: [{ collectionId: id(11), edition: 4, alias: 'lore' }],
    },
  ]);
  const carried = await db.transaction((tx) =>
    new ConfigurationRepository().findCarriedReferences(tx, id(3), 2),
  );
  assert.deepEqual([...carried], [[id(11), { edition: 4, alias: 'lore' }]]);
});
