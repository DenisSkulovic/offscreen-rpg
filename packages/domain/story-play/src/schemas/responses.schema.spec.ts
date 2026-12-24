// Specification: what a start and the start offer carry (SP-11, SP-200).
import assert from 'node:assert/strict';
import { it } from 'node:test';
import { startOfferSchema, storySummarySchema } from './responses.schema.js';

it('SP-200 the start offer is a maximum alone', () => {
  assert.deepEqual(startOfferSchema.parse({ maximum: '5' }), { maximum: '5' });
  assert.deepEqual(
    startOfferSchema.safeParse({ maximum: '5', blocked: 'writer_busy' })
      .success,
    false,
  );
  assert.throws(() => startOfferSchema.parse({ maximum: 5 }));
});

it('SP-97 a listed story names its profile', () => {
  const listed = { storyId: 's', title: 't', state: 'playable' };
  const summary = storySummarySchema.parse({
    ...listed,
    profileName: 'Novelist',
  });
  assert.equal(summary.profileName, 'Novelist');
  assert.equal(storySummarySchema.safeParse(listed).success, false);
});
