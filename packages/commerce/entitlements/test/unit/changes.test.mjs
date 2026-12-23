import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import test from 'node:test';

// Unit checks of the change path's input bounds: an input outside them is refused before the
// transaction is used. The database-backed behavior is in test/integration.
const require = createRequire(import.meta.url);
const { createEntitlementServices } = require('@offscreen/entitlements');
const { features } = createEntitlementServices();

/** A transaction that fails the test if the call reaches it. */
const untouched = new Proxy(
  {},
  {
    get(_target, name) {
      throw new Error(`the transaction was used (${String(name)})`);
    },
  },
);

const valid = {
  changeId: randomUUID(),
  userId: 'user-1',
  feature: 'live_writing',
  held: true,
  expectedVersion: null,
  operator: 'operator-1',
  reason: 'closed access',
};

const outside = {
  'a change identity that is not a UUID': { changeId: 'change-1' },
  'an empty user': { userId: '' },
  'a user over 256 bytes': { userId: 'é'.repeat(129) },
  'an empty operator': { operator: '' },
  'a reason over 1,000 bytes': { reason: 'x'.repeat(1001) },
  'a version below 1': { expectedVersion: 0 },
  'the retired daily_steps feature': { feature: 'daily_steps' },
  'an unknown field': { dailyLimit: 200 },
};

for (const [what, change] of Object.entries(outside)) {
  test(`ENT-17 ENT-1 ${what} is invalid_input before the transaction is used`, async () => {
    assert.deepEqual(
      await features.setFeature(untouched, { ...valid, ...change }),
      {
        status: 'denied',
        reason: 'invalid_input',
      },
    );
  });
}
