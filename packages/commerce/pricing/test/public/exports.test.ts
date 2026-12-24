import assert from 'node:assert/strict';
import * as root from '@offscreen/pricing';
import { test } from 'vitest';

// The built package, as a consumer resolves it.
/** The names an entry exports; Node adds the last two to a CommonJS module it imports. */
const exportsOf = (entry: object) =>
  Object.keys(entry)
    .filter((name) => name !== 'default' && name !== 'module.exports')
    .sort();

test('PRC-4 the root exposes exactly the offer id and its reader', () => {
  assert.deepEqual(exportsOf(root), [
    'MEMBERSHIP_OFFER_ID',
    'readMembershipOffer',
  ]);
});
