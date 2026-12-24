// Specification: what publishing counts of a Library before it classes new documents (SP-96).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { scriptedDatabase } from '@offscreen/db/testing';
import { PublicationRepository } from './publication.repository.js';

const LIBRARY = '00000000-0000-4000-8000-000000000004';

it('SP-96: the spoiler-sensitive documents a Library has had are counted, none as zero', async () => {
  for (const [answer, held] of [
    [[{ n: 3 }], 3],
    [[], 0],
  ] as const) {
    const { db } = scriptedDatabase([
      {
        statement: 'from "story_document_class" where',
        values: [LIBRARY, 'spoiler_sensitive'],
        answer: [...answer],
      },
    ]);
    const records = new PublicationRepository(db, () => new Date(0));
    assert.equal(
      await db.transaction((tx) => records.countSpoilers(tx, LIBRARY)),
      held,
    );
  }
});
