import assert from 'node:assert/strict';
import { test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { steps, storyId } from '../../test/fixtures/scripted.js';
import { ErasureRepository } from './erasure.repository.js';
import { StoryErasureService } from './story-erasure.service.js';

test('STY-49 STY-85 STY-88 an erasure marks the story first, then empties its revisions and renames their references, in the caller’s transaction', async () => {
  const scripted = scriptedDatabase([
    { statement: 'update "story" set', values: [' ', storyId] },
    { statement: 'update "story_configuration" set', values: ['""', storyId] },
    {
      statement: 'update "story_configuration_reference" set',
      values: [storyId],
    },
  ]);
  const erasure = new StoryErasureService(new ErasureRepository());

  await scripted.db.transaction((tx) => erasure.eraseScope(tx, storyId));

  assert.deepEqual(steps(scripted.statements), [
    'begin',
    'update story',
    'update story_configuration',
    'update story_configuration_reference',
    'commit',
  ]);
  assert.match(
    scripted.statements[1]?.text ?? '',
    /"erased_at" is null/,
    'an erased story keeps the time it was erased at',
  );
});
