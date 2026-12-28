// Specification: what an erasure empties in Story Play's own rows (SP-318). That every word is gone,
// and that the database allows nothing else (SP-345), is proved in the integration suites.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { StoryWordsRepository } from './story-words.repository.js';
import { STORY } from '../../test/fixtures/illustration-fixtures.js';

const TABLES = [
  'story_passage',
  'story_setup',
  'story_step',
  'story_workspace_revision',
  'story_attempt',
];

it('SP-318 each table that holds words is emptied for that story alone, in the erasure’s transaction', async () => {
  const { db, statements } = scriptedDatabase(
    TABLES.map((table) => ({
      statement: new RegExp(`update ${table}\\b`),
      values: [STORY],
    })),
  );

  await db.transaction((tx) =>
    new StoryWordsRepository().eraseScope(tx, STORY),
  );

  const updates = statements.filter((s) => /\bupdate\b/.test(s.text));
  assert.equal(updates.length, TABLES.length);
  for (const update of updates) {
    assert.ok(update.values.includes(STORY));
  }
});

it('SP-318 the workspace is found through the story’s steps, which are indexed, not by reading every revision', async () => {
  const { db, statements } = scriptedDatabase(
    TABLES.map((table) => ({
      statement: new RegExp(`update ${table}\\b`),
      values: [STORY],
    })),
  );

  await db.transaction((tx) =>
    new StoryWordsRepository().eraseScope(tx, STORY),
  );

  const workspace = statements.find((s) =>
    s.text.includes('story_workspace_revision'),
  );
  assert.match(
    workspace?.text.replace(/\s+/g, ' ') ?? '',
    /step_id in \(select id from story_step where story_id = \$1\)/,
  );
});
