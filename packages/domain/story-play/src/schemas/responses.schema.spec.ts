// Specification: what the start offer and the list of stories carry (SP-97, SP-200).
import assert from 'node:assert/strict';
import { it } from 'vitest';
import {
  passageSchema,
  startOfferSchema,
  storySummarySchema,
} from './responses.schema.js';

it('SP-200 the start offer says only that the mode is offered', () => {
  assert.deepEqual(startOfferSchema.parse({}), {});
  assert.equal(startOfferSchema.safeParse({ maximum: '5' }).success, false);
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

it('SP-422 the only pictures of a passage are those of its offers', () => {
  assert.ok(!('illustration' in passageSchema.shape));
  assert.ok('pictures' in passageSchema.shape);
});
