import assert from 'node:assert/strict';
import * as root from '@offscreen/pricing';
import { test } from 'vitest';

test('PRC-4 the root exposes exactly the offer id and the function that finds the offer', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'MEMBERSHIP_OFFER_ID',
    'findMembershipOffer',
  ]);
});
