import assert from 'node:assert/strict';
import * as root from '@offscreen/pricing';
import { test } from 'vitest';

// The built package, as a consumer resolves it.

test('PRC-4 the root exposes exactly the offer id and its reader', () => {
  assert.deepEqual(Object.keys(root).sort(), [
    'MEMBERSHIP_OFFER_ID',
    'readMembershipOffer',
  ]);
});
