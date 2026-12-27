// Specification: what saving a published passage records (SP-81, SP-83). The SQL is proved in
// publication.integration.
import { expect, test } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { PublicationRepository } from './publication.repository.js';

const STORY = '00000000-0000-4000-8000-000000000004';
const PUBLISHED = '2026-06-01T12:00:00.000Z';

test('SP-81 SP-83 a saved passage keeps the instant of its publishing, and its step its number', async () => {
  const { db, queries } = scriptedDatabase([
    { statement: 'insert into "story_passage"' },
    { statement: 'update "story_step"', values: [2, 'step'] },
  ]);
  const records = new PublicationRepository(db, () => new Date(PUBLISHED));

  await db.transaction((tx) =>
    records.savePassage(tx, {
      storyId: STORY,
      number: 2,
      title: 'Night',
      textId: 'text',
      options: [],
      profileRevision: 1,
      libraryEdition: 3,
      atHand: [],
      stepId: 'step',
    }),
  );

  expect(queries()[0]?.values).toContain(PUBLISHED);
});
