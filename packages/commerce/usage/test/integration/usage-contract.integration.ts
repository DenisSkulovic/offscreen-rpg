// The real Usage keeps the contract its fake is held to (USG-72).
// Needs USAGE_TEST_ADMIN_URL (a disposable PostgreSQL only).
import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { afterAll, afterEach, beforeAll } from 'vitest';
import { setFreeze } from '../fixtures/administration.js';
import { services } from '../fixtures/funded.js';
import { createTestDatabase } from '@offscreen/db/test-database';
import type { TestDatabase } from '@offscreen/db/test-database';
import { assertReconciled } from '../fixtures/reconcile.js';
import { fundedAccount, run } from '../fixtures/usage.js';
import { usageContract } from '../fixtures/usage-contract.js';

let t: TestDatabase;
const versions = new Map<string, number>();
beforeAll(async () => {
  t = await createTestDatabase();
});
afterAll(async () => {
  await t.close();
});
afterEach(() => assertReconciled(t.admin));

usageContract(() => ({
  db: t.db,
  usage: services,
  payer: () => fundedAccount(t),
  setFrozen: async (accountId, frozen) => {
    const set = await run(t.owner, (tx, fin) =>
      setFreeze(tx, fin, {
        changeId: randomUUID(),
        accountId,
        frozen,
        expectedVersion: versions.get(accountId) ?? null,
        operatorId: 'operator',
        reason: 'test',
      }),
    );
    if (set.kind !== 'set') {
      assert.fail(`the freeze was not set: ${set.kind}`);
    }
    versions.set(accountId, set.version);
  },
}));
