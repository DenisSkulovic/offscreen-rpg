import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import test from 'node:test';

const require = createRequire(import.meta.url);

test('PRC-4 the root exposes exactly the offer id and its reader', () => {
  assert.deepEqual(Object.keys(require('@offscreen/pricing')).sort(), [
    'MEMBERSHIP_OFFER_ID',
    'readMembershipOffer',
  ]);
});
