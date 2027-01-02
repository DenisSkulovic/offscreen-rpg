import assert from 'node:assert/strict';
import { test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { id, steps, storyId } from '../../test/fixtures/scripted.js';
import { ErasureRepository } from './erasure.repository.js';
import { StoryErasureService } from './story-erasure.service.js';

type GivenBack =
  | { readonly kind: 'given_back'; readonly more: boolean }
  | { readonly kind: 'in_use' };

const emptying = [
  { statement: 'update "story" set', values: [' ', storyId] },
  { statement: 'update "story_configuration" set', values: ['""', storyId] },
  {
    statement: 'delete from "story_configuration_reference"',
    values: [storyId],
    // Two revisions held the one collection.
    answer: [{ collection_id: id(3) }, { collection_id: id(3) }],
  },
];

/** Stories' own statements scripted, and Document Collections answering `answers` in order. */
function erasing(...answers: GivenBack[]) {
  const scripted = scriptedDatabase(emptying);
  const asked: string[] = [];
  const erasure = new StoryErasureService(new ErasureRepository(), {
    giveBackAdoptions: async (_tx, adopterId) => {
      const done = scripted.statements.at(-1)?.text ?? '';
      assert.match(done, /^delete from "story_configuration_reference"/);
      asked.push(adopterId);
      return await Promise.resolve(answers.shift() ?? { kind: 'in_use' });
    },
  });
  const run = () =>
    scripted.db.transaction((tx) => erasure.eraseScope(tx, storyId));
  return { scripted, asked, run };
}

test('STY-49 STY-85 STY-97 STY-99 an erasure marks the story first, empties its revisions, removes its references and then gives back until nothing is left', async () => {
  const { scripted, asked, run } = erasing(
    { kind: 'given_back', more: true },
    { kind: 'given_back', more: false },
  );

  await run();

  assert.deepEqual(steps(scripted.statements), [
    'begin',
    'savepoint',
    'update story',
    'update story_configuration',
    'delete story_configuration_reference',
    'release',
    'commit',
  ]);
  assert.deepEqual(asked, [storyId, storyId]);
  assert.match(
    scripted.queries()[0]?.text ?? '',
    /"erased_at" is null/,
    'an erased story keeps the time it was erased at',
  );
});

test('STY-98 an adoption that cannot be given back fails the erasure, which takes itself back and names the collection', async () => {
  const { scripted, run } = erasing({ kind: 'in_use' });

  await assert.rejects(run(), new RegExp(`in use: ${id(3)}$`));

  // The savepoint is taken back first, then the caller's transaction as the error passes it.
  assert.deepEqual(steps(scripted.statements).slice(-2), [
    'rollback',
    'rollback',
  ]);
});
