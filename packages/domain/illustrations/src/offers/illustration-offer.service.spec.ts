// Specification: the service of offers over a stub of its repository: what it reads, saves with a
// passage, sizes and erases (IL-22, IL-26, IL-27, IL-36). The reading itself is in offer.rules.spec.ts;
// what PostgreSQL does with it is proved in test/integration and with
// migration 0066 in tools/db-migrations.
import assert from 'node:assert/strict';
import { it } from 'vitest';
import { scriptedDatabase } from '@offscreen/db/testing';
import { IllustrationOfferService } from './illustration-offer.service.js';

function offersOver() {
  const inserted: unknown[] = [];
  const erased: string[] = [];
  const offers = new IllustrationOfferService({
    list: () => Promise.resolve([]),
    findPrompt: () => Promise.resolve(undefined),
    insert: (_tx, rows) => {
      inserted.push(rows);
      return Promise.resolve();
    },
    deleteByStory: (_tx, storyId) => {
      erased.push(storyId);
      return Promise.resolve();
    },
  });
  return { offers, inserted, erased, db: scriptedDatabase().db };
}

it('IL-22 what is given for a passage is read for its number of paragraphs', () => {
  const [offer] = offersOver().offers.read([{ prompt: 'one', place: 9 }], 2);
  assert.deepEqual([offer?.number, offer?.place], [1, 2]);
});

it('IL-26 the offers of a passage are saved together, each with its story and passage', async () => {
  const run = offersOver();
  const offered = run.offers.read([{ prompt: 'one' }, { prompt: 'two' }], 1);
  await run.db.transaction((tx) =>
    run.offers.save(tx, { storyId: 'story', passage: 4 }, offered),
  );
  assert.deepEqual(run.inserted, [
    offered.map((offer) => ({ ...offer, storyId: 'story', passageNumber: 4 })),
  ]);
});

it('IL-26 a passage without offers saves nothing', async () => {
  const run = offersOver();
  await run.db.transaction((tx) =>
    run.offers.save(tx, { storyId: 'story', passage: 4 }, []),
  );
  assert.deepEqual(run.inserted, []);
});

it('IL-27 the size of a shape is what a picture of it is asked for', () => {
  assert.deepEqual(offersOver().offers.sizeOf('portrait'), {
    width: 768,
    height: 1024,
  });
});

it('IL-36 erasing a story deletes every offer of the story', async () => {
  const run = offersOver();
  await run.db.transaction((tx) => run.offers.eraseScope(tx, 'story'));
  assert.deepEqual(run.erased, ['story']);
});
